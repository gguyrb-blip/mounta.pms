-- 100 — Guest pop-ups the owner writes and changes from Admin
--
-- The Stay Pass had one pop-up, the valuables warning, written into the code:
-- changing a word meant a deploy, and it went to every dorm guest or nobody.
-- Now each pop-up is a row: a title and a message (Thai, with English and
-- Chinese beside it), who sees it — everyone at the property, guests in some
-- room types, or guests in particular rooms / beds — and optional dates.
--
-- A guest answers "รับทราบ" once; editing the message (updated_at) asks again.
-- Scoped by property_id like everything else here; tenancy (org_id) comes
-- through properties. Read and written only by the server (service role):
-- RLS on, no public policy.
-- Idempotent: safe to run twice.

CREATE TABLE IF NOT EXISTS public.guest_notices (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  property_id  uuid NOT NULL REFERENCES public.properties(id) ON DELETE CASCADE,
  title_th     text NOT NULL,
  body_th      text NOT NULL,
  title_en     text,
  body_en      text,
  title_zh     text,
  body_zh      text,
  -- all = every guest at the property; type = guests in room_types;
  -- unit = guests in unit_ids (rooms.id for a private room, beds.id for a bed).
  target       text NOT NULL DEFAULT 'all' CHECK (target IN ('all', 'type', 'unit')),
  room_types   text[] NOT NULL DEFAULT '{}',
  unit_ids     uuid[] NOT NULL DEFAULT '{}',
  -- The icon: info, warning, or lock (valuables, lockers, keys).
  tone         text NOT NULL DEFAULT 'info' CHECK (tone IN ('info', 'warning', 'lock')),
  starts_on    date,
  ends_on      date,
  active       boolean NOT NULL DEFAULT true,
  sort         integer NOT NULL DEFAULT 0,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_guest_notices_property ON public.guest_notices (property_id, active);
ALTER TABLE public.guest_notices ENABLE ROW LEVEL SECURITY;

-- The valuables pop-up that was in the code, as the first row: dorm guests at
-- the hostel, the same words in all three languages. Added once only.
INSERT INTO public.guest_notices
  (property_id, title_th, body_th, title_en, body_en, title_zh, body_zh, target, room_types, tone, sort)
SELECT p.id,
  'โปรดดูแลทรัพย์สินมีค่าของท่าน',
  'กรุณารับผิดชอบต่อทรัพย์สินมีค่าของท่าน ไม่เก็บของมีค่าไว้ตรงที่นอนของท่าน กรุณาเก็บของมีค่าไว้ในล็อกเกอร์ที่ทางที่พักจัดให้ และตรวจสอบว่าทำการล็อคแล้วทุกครั้ง',
  'Please look after your valuables',
  'Please take care of your valuables. Do not leave them on or around your bed — keep them in the locker provided and check that it is locked every time.',
  '请妥善保管您的贵重物品',
  '请妥善保管您的贵重物品。请勿将贵重物品放在床位上或周围，请存放在住宿提供的储物柜内，并每次确认已上锁。',
  'type', ARRAY['male_dorm', 'female_dorm', 'mixed_dorm'], 'lock', 0
FROM public.properties p
WHERE p.slug = 'thungsao'
  AND NOT EXISTS (SELECT 1 FROM public.guest_notices n WHERE n.property_id = p.id);

NOTIFY pgrst, 'reload schema';

-- Proof
SELECT n.title_th, n.target, n.room_types, n.active, p.slug
FROM public.guest_notices n JOIN public.properties p ON p.id = n.property_id;
