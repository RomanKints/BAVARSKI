-- BAVARSKI V76 chat feature migration
-- Applied to project cgrfgrxfbjffqfrroggl on 2026-12-07 via migrations
-- 20261207151734 (features) and 20261207151955 (follow-up functions and audio bucket types).
-- Does not modify warehouse, orders, stock, or operations tables.

ALTER TABLE public.chat_messages
  ADD COLUMN IF NOT EXISTS reply_to_id uuid,
  ADD COLUMN IF NOT EXISTS reply_author_name text,
  ADD COLUMN IF NOT EXISTS reply_body text,
  ADD COLUMN IF NOT EXISTS message_type text NOT NULL DEFAULT 'text';

CREATE TABLE IF NOT EXISTS private.chat_message_reactions (
  message_id uuid NOT NULL REFERENCES public.chat_messages(id) ON DELETE CASCADE,
  employee_id uuid NOT NULL REFERENCES private.chat_employees(id) ON DELETE CASCADE,
  emoji text NOT NULL CHECK (emoji IN ('👍','❤️','😂','🔥','👀','👏')),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (message_id, employee_id, emoji)
);
CREATE TABLE IF NOT EXISTS private.chat_pinned_messages (
  message_id uuid PRIMARY KEY REFERENCES public.chat_messages(id) ON DELETE CASCADE,
  pinned_by uuid NOT NULL REFERENCES private.chat_employees(id),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS private.chat_message_reads (
  message_id uuid NOT NULL REFERENCES public.chat_messages(id) ON DELETE CASCADE,
  employee_id uuid NOT NULL REFERENCES private.chat_employees(id) ON DELETE CASCADE,
  read_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (message_id, employee_id)
);
CREATE INDEX IF NOT EXISTS chat_message_reactions_message_idx ON private.chat_message_reactions(message_id);
CREATE INDEX IF NOT EXISTS chat_message_reads_message_idx ON private.chat_message_reads(message_id);
CREATE INDEX IF NOT EXISTS chat_messages_body_search_idx ON public.chat_messages USING gin (to_tsvector('simple', body));
ALTER TABLE private.chat_message_reactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.chat_pinned_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE private.chat_message_reads ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.chat_send_message_v2(p_body text, p_reply_to_id uuid DEFAULT NULL)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE v_id uuid; v_employee uuid; v_name text; v_body text; v_reply_author text; v_reply_body text;
BEGIN
  v_employee := private.chat_current_employee_id();
  IF v_employee IS NULL THEN RAISE EXCEPTION 'Chat login required'; END IF;
  v_body := btrim(coalesce(p_body,''));
  IF char_length(v_body)>5000 THEN RAISE EXCEPTION 'Message is too long'; END IF;
  IF v_body='' THEN RAISE EXCEPTION 'Message is empty'; END IF;
  SELECT display_name INTO v_name FROM private.chat_employees WHERE id=v_employee;
  IF p_reply_to_id IS NOT NULL THEN
    SELECT author_name,left(body,500) INTO v_reply_author,v_reply_body FROM public.chat_messages WHERE id=p_reply_to_id;
  END IF;
  INSERT INTO public.chat_messages(employee_id,author_name,body,reply_to_id,reply_author_name,reply_body,message_type)
  VALUES(v_employee,v_name,v_body,p_reply_to_id,v_reply_author,v_reply_body,'text') RETURNING id INTO v_id;
  RETURN jsonb_build_object('id',v_id,'employee_id',v_employee,'author_name',v_name,'body',v_body,'created_at',now(),
    'reply_to_id',p_reply_to_id,'reply_author_name',v_reply_author,'reply_body',v_reply_body,'message_type','text');
END $$;

CREATE OR REPLACE FUNCTION public.chat_react_message(p_message_id uuid,p_emoji text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE v_employee uuid; v_deleted integer; v_removed boolean;
BEGIN
  v_employee:=private.chat_current_employee_id();
  IF v_employee IS NULL THEN RAISE EXCEPTION 'Chat login required'; END IF;
  IF p_emoji NOT IN ('👍','❤️','😂','🔥','👀','👏') THEN RAISE EXCEPTION 'Unsupported reaction'; END IF;
  IF NOT EXISTS(SELECT 1 FROM public.chat_messages WHERE id=p_message_id) THEN RAISE EXCEPTION 'Message not found'; END IF;
  DELETE FROM private.chat_message_reactions WHERE message_id=p_message_id AND employee_id=v_employee AND emoji=p_emoji;
  GET DIAGNOSTICS v_deleted = ROW_COUNT;
  v_removed := v_deleted > 0;
  IF NOT v_removed THEN
    INSERT INTO private.chat_message_reactions(message_id,employee_id,emoji) VALUES(p_message_id,v_employee,p_emoji) ON CONFLICT DO NOTHING;
  END IF;
  RETURN jsonb_build_object('ok',true,'removed',v_removed);
END $$;

CREATE OR REPLACE FUNCTION public.chat_pin_message(p_message_id uuid,p_is_pinned boolean)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE v_employee uuid;
BEGIN
  v_employee:=private.chat_current_employee_id();
  IF v_employee IS NULL OR NOT private.chat_is_admin() THEN RAISE EXCEPTION 'Admin permission required'; END IF;
  IF p_is_pinned THEN
    IF NOT EXISTS(SELECT 1 FROM public.chat_messages WHERE id=p_message_id) THEN RAISE EXCEPTION 'Message not found'; END IF;
    INSERT INTO private.chat_pinned_messages(message_id,pinned_by) VALUES(p_message_id,v_employee)
    ON CONFLICT(message_id) DO UPDATE SET pinned_by=excluded.pinned_by,created_at=now();
  ELSE DELETE FROM private.chat_pinned_messages WHERE message_id=p_message_id; END IF;
  RETURN true;
END $$;

CREATE OR REPLACE FUNCTION public.chat_get_pinned_messages()
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
DECLARE v_employee uuid;
BEGIN
  v_employee:=private.chat_current_employee_id();
  IF v_employee IS NULL THEN RAISE EXCEPTION 'Chat login required'; END IF;
  RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('id',m.id,'author_name',m.author_name,'body',m.body,'created_at',m.created_at) ORDER BY p.created_at DESC)
    FROM private.chat_pinned_messages p JOIN public.chat_messages m ON m.id=p.message_id),'[]'::jsonb);
END $$;

CREATE OR REPLACE FUNCTION public.chat_mark_messages_read(p_message_ids uuid[])
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE v_employee uuid; v_count integer;
BEGIN
  v_employee:=private.chat_current_employee_id();
  IF v_employee IS NULL THEN RAISE EXCEPTION 'Chat login required'; END IF;
  INSERT INTO private.chat_message_reads(message_id,employee_id,read_at)
  SELECT m.id,v_employee,now() FROM public.chat_messages m
  WHERE m.id=ANY(coalesce(p_message_ids,'{}'::uuid[])) AND m.employee_id<>v_employee
  ON CONFLICT(message_id,employee_id) DO UPDATE SET read_at=excluded.read_at;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END $$;

CREATE OR REPLACE FUNCTION public.chat_get_readers(p_message_ids uuid[])
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
DECLARE v_employee uuid;
BEGIN
  v_employee:=private.chat_current_employee_id();
  IF v_employee IS NULL THEN RAISE EXCEPTION 'Chat login required'; END IF;
  RETURN coalesce((SELECT jsonb_agg(jsonb_build_object('message_id',r.message_id,'readers',r.readers)) FROM (
    SELECT mr.message_id,jsonb_agg(jsonb_build_object('employee_id',e.id,'display_name',e.display_name,'read_at',mr.read_at) ORDER BY mr.read_at) readers
    FROM private.chat_message_reads mr JOIN private.chat_employees e ON e.id=mr.employee_id AND e.is_active
    WHERE mr.message_id=ANY(coalesce(p_message_ids,'{}'::uuid[])) GROUP BY mr.message_id
  ) r),'[]'::jsonb);
END $$;

CREATE OR REPLACE FUNCTION public.chat_search_messages(p_query text)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
DECLARE v_employee uuid; v_query text;
BEGIN
  v_employee:=private.chat_current_employee_id();
  IF v_employee IS NULL THEN RAISE EXCEPTION 'Chat login required'; END IF;
  v_query:=btrim(coalesce(p_query,''));
  IF char_length(v_query)<2 THEN RAISE EXCEPTION 'Search query is too short'; END IF;
  RETURN coalesce((SELECT jsonb_agg(x.message ORDER BY x.created_at ASC) FROM (
    SELECT m.created_at,jsonb_build_object(
      'id',m.id,'employee_id',m.employee_id,'author_name',m.author_name,'body',m.body,'created_at',m.created_at,
      'reply_to_id',m.reply_to_id,'reply_author_name',m.reply_author_name,'reply_body',m.reply_body,'message_type',m.message_type,
      'is_pinned',EXISTS(SELECT 1 FROM private.chat_pinned_messages p WHERE p.message_id=m.id),
      'reactions',coalesce((SELECT jsonb_agg(jsonb_build_object('emoji',g.emoji,'count',g.cnt,'mine',g.mine)) FROM (
        SELECT emoji,count(*) cnt,bool_or(employee_id=v_employee) mine FROM private.chat_message_reactions WHERE message_id=m.id GROUP BY emoji
      ) g),'[]'::jsonb),
      'attachments',coalesce((SELECT jsonb_agg(jsonb_build_object('id',a.id,'storage_path',a.storage_path,'mime_type',a.mime_type,'file_name',a.file_name,'file_size',a.file_size,'expires_at',a.expires_at) ORDER BY a.created_at)
        FROM public.chat_attachments a WHERE a.message_id=m.id AND a.expires_at>now()),'[]'::jsonb)
    ) message
    FROM public.chat_messages m WHERE m.created_at>now()-interval '30 days'
      AND (m.body ILIKE '%'||v_query||'%' OR m.author_name ILIKE '%'||v_query||'%')
    ORDER BY m.created_at DESC LIMIT 100
  ) x),'[]'::jsonb);
END $$;

CREATE OR REPLACE FUNCTION public.chat_send_voice_message(p_storage_path text,p_mime_type text,p_file_name text,p_file_size bigint)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO '' AS $$
DECLARE v_employee uuid; v_name text; v_id uuid; v_attachment uuid;
BEGIN
  v_employee:=private.chat_current_employee_id();
  IF v_employee IS NULL THEN RAISE EXCEPTION 'Chat login required'; END IF;
  IF p_storage_path NOT LIKE v_employee::text||'/%' THEN RAISE EXCEPTION 'Invalid storage path'; END IF;
  IF p_file_size<=0 OR p_file_size>15000000 THEN RAISE EXCEPTION 'Voice message exceeds 15 MB'; END IF;
  IF p_mime_type NOT IN ('audio/webm','audio/webm;codecs=opus','audio/mp4','audio/aac','audio/mpeg') THEN RAISE EXCEPTION 'Unsupported audio type'; END IF;
  IF NOT EXISTS(SELECT 1 FROM storage.objects WHERE bucket_id='bavarski-chat' AND name=p_storage_path) THEN RAISE EXCEPTION 'Uploaded file not found'; END IF;
  SELECT display_name INTO v_name FROM private.chat_employees WHERE id=v_employee;
  INSERT INTO public.chat_messages(employee_id,author_name,body,message_type) VALUES(v_employee,v_name,'','voice') RETURNING id INTO v_id;
  INSERT INTO public.chat_attachments(message_id,employee_id,storage_path,mime_type,file_name,file_size,expires_at)
  VALUES(v_id,v_employee,p_storage_path,p_mime_type,left(coalesce(p_file_name,'Голосовое сообщение'),180),p_file_size,now()+interval '7 days') RETURNING id INTO v_attachment;
  RETURN jsonb_build_object('id',v_id,'employee_id',v_employee,'author_name',v_name,'body','','created_at',now(),'message_type','voice','attachment_id',v_attachment);
END $$;

CREATE OR REPLACE FUNCTION public.chat_get_messages(p_before timestamptz DEFAULT NULL,p_limit integer DEFAULT 50)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
DECLARE v_employee uuid;
BEGIN
  v_employee:=private.chat_current_employee_id();
  IF v_employee IS NULL THEN RAISE EXCEPTION 'Chat login required'; END IF;
  RETURN coalesce((SELECT jsonb_agg(x.message ORDER BY x.created_at ASC) FROM (
    SELECT m.created_at,jsonb_build_object(
      'id',m.id,'employee_id',m.employee_id,'author_name',m.author_name,'body',m.body,'created_at',m.created_at,
      'reply_to_id',m.reply_to_id,'reply_author_name',m.reply_author_name,'reply_body',m.reply_body,'message_type',m.message_type,
      'is_pinned',EXISTS(SELECT 1 FROM private.chat_pinned_messages p WHERE p.message_id=m.id),
      'reactions',coalesce((SELECT jsonb_agg(jsonb_build_object('emoji',g.emoji,'count',g.cnt,'mine',g.mine)) FROM (
        SELECT emoji,count(*) cnt,bool_or(employee_id=v_employee) mine FROM private.chat_message_reactions WHERE message_id=m.id GROUP BY emoji
      ) g),'[]'::jsonb),
      'attachments',coalesce((SELECT jsonb_agg(jsonb_build_object('id',a.id,'storage_path',a.storage_path,'mime_type',a.mime_type,'file_name',a.file_name,'file_size',a.file_size,'expires_at',a.expires_at) ORDER BY a.created_at)
        FROM public.chat_attachments a WHERE a.message_id=m.id AND a.expires_at>now()),'[]'::jsonb)
    ) message FROM public.chat_messages m
    WHERE p_before IS NULL OR m.created_at<p_before ORDER BY m.created_at DESC LIMIT greatest(1,least(coalesce(p_limit,50),100))
  ) x),'[]'::jsonb);
END $$;

REVOKE ALL ON FUNCTION public.chat_send_message_v2(text,uuid) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.chat_react_message(uuid,text) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.chat_pin_message(uuid,boolean) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.chat_get_pinned_messages() FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.chat_mark_messages_read(uuid[]) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.chat_get_readers(uuid[]) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.chat_search_messages(text) FROM PUBLIC,anon;
REVOKE ALL ON FUNCTION public.chat_send_voice_message(text,text,text,bigint) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.chat_send_message_v2(text,uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.chat_react_message(uuid,text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.chat_pin_message(uuid,boolean) TO authenticated;
GRANT EXECUTE ON FUNCTION public.chat_get_pinned_messages() TO authenticated;
GRANT EXECUTE ON FUNCTION public.chat_mark_messages_read(uuid[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.chat_get_readers(uuid[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.chat_search_messages(text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.chat_send_voice_message(text,text,text,bigint) TO authenticated;


CREATE OR REPLACE FUNCTION public.chat_get_message(p_message_id uuid)
RETURNS jsonb LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path TO '' AS $$
DECLARE v_employee uuid;
BEGIN
  v_employee:=private.chat_current_employee_id();
  IF v_employee IS NULL THEN RAISE EXCEPTION 'Chat login required'; END IF;
  RETURN (SELECT jsonb_build_object(
    'id',m.id,'employee_id',m.employee_id,'author_name',m.author_name,'body',m.body,'created_at',m.created_at,
    'reply_to_id',m.reply_to_id,'reply_author_name',m.reply_author_name,'reply_body',m.reply_body,'message_type',m.message_type,
    'is_pinned',EXISTS(SELECT 1 FROM private.chat_pinned_messages p WHERE p.message_id=m.id),
    'reactions',coalesce((SELECT jsonb_agg(jsonb_build_object('emoji',g.emoji,'count',g.cnt,'mine',g.mine)) FROM (
      SELECT emoji,count(*) cnt,bool_or(employee_id=v_employee) mine FROM private.chat_message_reactions WHERE message_id=m.id GROUP BY emoji
    ) g),'[]'::jsonb),
    'attachments',coalesce((SELECT jsonb_agg(jsonb_build_object('id',a.id,'storage_path',a.storage_path,'mime_type',a.mime_type,'file_name',a.file_name,'file_size',a.file_size,'expires_at',a.expires_at) ORDER BY a.created_at)
      FROM public.chat_attachments a WHERE a.message_id=m.id AND a.expires_at>now()),'[]'::jsonb)
  ) FROM public.chat_messages m WHERE m.id=p_message_id);
END $$;
REVOKE ALL ON FUNCTION public.chat_get_message(uuid) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.chat_get_message(uuid) TO authenticated;

-- Voice-note MIME types only; existing image/video types and private bucket remain unchanged.
UPDATE storage.buckets SET allowed_mime_types=ARRAY['image/jpeg','image/png','image/webp','video/mp4','video/webm','audio/webm','audio/mp4','audio/aac','audio/mpeg']
WHERE id='bavarski-chat';
