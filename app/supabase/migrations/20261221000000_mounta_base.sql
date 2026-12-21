-- Mounta PMS — base schema
--
-- One migration for a new hotel's Supabase project. It is the end state of the
-- 104 migrations the app grew up with, replayed on Postgres 16 and dumped, with:
--   * no data — no properties, rooms, beds, lockers, guests or notices;
--   * row level security on every table, and no policy that lets the public
--     (anon) or a signed-in browser (authenticated) read or write anything.
--     The app talks to the database only from the server with the service-role
--     key, which bypasses RLS; the browser uses Supabase only for Realtime
--     broadcast, which needs no table access;
--   * the public-read policies on properties, rooms and beds removed: those
--     tables hold lockbox, key-box and Wi-Fi codes;
--   * storage buckets and their policies (passports, receipts and lost-found
--     private; room-photos public).

create extension if not exists pgcrypto with schema extensions;
create extension if not exists "uuid-ossp" with schema extensions;

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Name: public; Type: SCHEMA; Schema: -; Owner: -
--



--
-- Name: bed_position; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.bed_position AS ENUM (
    'upper',
    'lower',
    'single'
);


--
-- Name: bed_status; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.bed_status AS ENUM (
    'available',
    'occupied',
    'maintenance'
);


--
-- Name: booking_source; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.booking_source AS ENUM (
    'direct',
    'airbnb',
    'booking_com',
    'agoda',
    'line_oa',
    'walk_in',
    'travel_agent',
    'trip_com',
    'complimentary'
);


--
-- Name: booking_status; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.booking_status AS ENUM (
    'confirmed',
    'checked_in',
    'checked_out',
    'cancelled',
    'no_show',
    'pending',
    'open_date'
);


--
-- Name: locker_status; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.locker_status AS ENUM (
    'available',
    'assigned',
    'maintenance'
);


--
-- Name: payment_method; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.payment_method AS ENUM (
    'promptpay',
    'card',
    'cash',
    'ota_prepaid'
);


--
-- Name: payment_status; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.payment_status AS ENUM (
    'pending',
    'paid',
    'partial',
    'refunded',
    'paid_online'
);


--
-- Name: room_type; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public.room_type AS ENUM (
    'mixed_dorm',
    'female_dorm',
    'private_twin',
    'private_queen',
    'male_dorm'
);


--
-- Name: check_no_double_book(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.check_no_double_book() RETURNS trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO 'public'
    AS $$
declare
  unit_key text := coalesce(new.bed_id::text, new.room_id::text);
  new_start date := new.check_in_date;
  new_end date := new.check_out_date;
  today date := (now() at time zone 'Asia/Bangkok')::date;
  clash_ref text;
begin
  if new.status in ('cancelled', 'no_show') or unit_key is null then
    return new;
  end if;

  -- In the house, or already gone: only tonight onwards can still clash. The
  -- nights already slept are history — including the history of a guest who
  -- moved beds part-way, whose past nights sat in another unit (102).
  if new.status in ('checked_in', 'checked_out') and today > new_start then
    new_start := today;
  end if;

  -- The row being written may itself be an early departure (097).
  if new.status = 'checked_out' and new.actual_check_out_at is not null
     and (new.actual_check_out_at at time zone 'Asia/Bangkok')::date < new.check_out_date then
    new_end := greatest((new.actual_check_out_at at time zone 'Asia/Bangkok')::date, new.check_in_date);
  end if;

  if new_start >= new_end then
    return new;
  end if;

  select b.booking_ref into clash_ref
  from public.bookings b
  where b.id <> new.id
    and b.status not in ('cancelled', 'no_show')
    and coalesce(b.bed_id::text, b.room_id::text) = unit_key
    and b.check_in_date < new_end
    and (case
           when b.status = 'checked_out' and b.actual_check_out_at is not null
                and (b.actual_check_out_at at time zone 'Asia/Bangkok')::date < b.check_out_date
           then greatest((b.actual_check_out_at at time zone 'Asia/Bangkok')::date, b.check_in_date)
           else b.check_out_date
         end) > new_start
  limit 1;

  if clash_ref is not null then
    raise exception 'DOUBLE_BOOK: unit already booked for these dates (clash: %)', clash_ref;
  end if;

  return new;
end;
$$;


--
-- Name: mark_room_dirty_on_checkout(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.mark_room_dirty_on_checkout() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
declare
  v_cleaned_today boolean;
  -- A unit taken out of the inventory stays out of it: 'out of order' is a
  -- decision about the bed, and a guest leaving does not overrule it.
  v_held text[] := array['out_of_order', 'out_of_service', 'maintenance'];
begin
  if new.status <> 'checked_out'
     or old.status is not distinct from 'checked_out' then
    return new;
  end if;

  if new.bed_id is not null then
    select exists (
      select 1 from public.room_cleaning_log
       where bed_id = new.bed_id
         and to_status = 'clean'
         and created_at >= (date_trunc('day', now() at time zone 'Asia/Bangkok') at time zone 'Asia/Bangkok')
    ) into v_cleaned_today;

    if not v_cleaned_today then
      update public.beds
         set clean_status = 'dirty', clean_updated_at = now()
       where id = new.bed_id
         and not (clean_status = any (v_held));

      -- Only log what actually changed: a held bed was not made dirty, and a
      -- row saying it was would be the record lying.
      if found then
        insert into public.room_cleaning_log (room_id, bed_id, property_id, from_status, to_status, notes)
        values (coalesce(new.room_id, (select room_id from public.beds where id = new.bed_id)),
                new.bed_id, new.property_id, 'clean', 'dirty',
                'Auto-marked dirty after check-out · ' || coalesce(new.booking_ref, new.id::text));
      end if;
    end if;

  elsif new.room_id is not null then
    select exists (
      select 1 from public.room_cleaning_log
       where room_id = new.room_id
         and bed_id is null
         and to_status = 'clean'
         and created_at >= (date_trunc('day', now() at time zone 'Asia/Bangkok') at time zone 'Asia/Bangkok')
    ) into v_cleaned_today;

    if not v_cleaned_today then
      update public.rooms
         set clean_status = 'dirty', clean_updated_at = now()
       where id = new.room_id
         and not (clean_status = any (v_held));

      if found then
        insert into public.room_cleaning_log (room_id, property_id, from_status, to_status, notes)
        values (new.room_id, new.property_id, 'clean', 'dirty',
                'Auto-marked dirty after check-out · ' || coalesce(new.booking_ref, new.id::text));
      end if;
    end if;
  end if;

  return new;
end;
$$;


--
-- Name: next_booking_counter(text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.next_booking_counter(p_source text) RETURNS integer
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
DECLARE
  v_next INT;
BEGIN
  UPDATE booking_counters
  SET current_value = current_value + 1,
      updated_at    = now()
  WHERE source = p_source
  RETURNING current_value INTO v_next;

  -- Auto-create the counter if missing
  IF v_next IS NULL THEN
    INSERT INTO booking_counters (source, current_value) VALUES (p_source, 1)
    ON CONFLICT (source) DO UPDATE SET current_value = booking_counters.current_value + 1, updated_at = now()
    RETURNING current_value INTO v_next;
  END IF;

  RETURN v_next;
END;
$$;


--
-- Name: sasani_bump(uuid); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.sasani_bump(p_property uuid) RETURNS integer
    LANGUAGE sql
    AS $$
  update public.properties set
    sasani_usage_count = case
      when sasani_usage_day = (now() at time zone 'Asia/Bangkok')::date
        then sasani_usage_count + 1
      else 1
    end,
    sasani_usage_day = (now() at time zone 'Asia/Bangkok')::date
  where id = p_property
  returning sasani_usage_count;
$$;


--
-- Name: sasani_count(uuid, text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.sasani_count(p_property uuid, p_event text) RETURNS void
    LANGUAGE sql
    AS $$
  insert into public.sasani_daily (property_id, day, event, count)
  values (p_property, (now() at time zone 'Asia/Bangkok')::date, p_event, 1)
  on conflict (property_id, day, event)
    do update set count = public.sasani_daily.count + 1;
$$;


--
-- Name: update_agents_updated_at(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.update_agents_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;


--
-- Name: update_staff_updated_at(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.update_staff_updated_at() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;


SET default_tablespace = '';

SET default_table_access_method = heap;

--
-- Name: agent_login_attempts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.agent_login_attempts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    code_tried text,
    ip_address text,
    success boolean NOT NULL,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: agents; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.agents (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    company_name text,
    contact_person text,
    phone text,
    email text,
    address text,
    tax_id text,
    commission_rate numeric(5,2) DEFAULT 10.00,
    payment_terms text DEFAULT 'Net 30'::text,
    notes text,
    active boolean DEFAULT true,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    net_rate numeric(10,2),
    access_code text,
    portal_enabled boolean DEFAULT true NOT NULL,
    net_rate_weekend numeric(10,2),
    net_rate_peaks jsonb DEFAULT '[]'::jsonb NOT NULL
);


--
-- Name: beds; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.beds (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    room_id uuid,
    bed_code text NOT NULL,
    "position" public.bed_position DEFAULT 'lower'::public.bed_position NOT NULL,
    status public.bed_status DEFAULT 'available'::public.bed_status NOT NULL,
    created_at timestamp with time zone DEFAULT now(),
    key_box_code text,
    clean_status text DEFAULT 'clean'::text NOT NULL,
    clean_updated_at timestamp with time zone,
    CONSTRAINT beds_clean_status_check CHECK ((clean_status = ANY (ARRAY['clean'::text, 'dirty'::text, 'cleaning'::text, 'inspection'::text, 'out_of_order'::text, 'out_of_service'::text, 'maintenance'::text])))
);


--
-- Name: booking_counters; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.booking_counters (
    source text NOT NULL,
    current_value integer DEFAULT 0 NOT NULL,
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: booking_emails; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.booking_emails (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    booking_id uuid NOT NULL,
    kind text NOT NULL,
    to_email text,
    status text NOT NULL,
    error text,
    sent_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    html text,
    subject text
);


--
-- Name: booking_guests; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.booking_guests (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    booking_id uuid NOT NULL,
    guest_index integer NOT NULL,
    full_name text NOT NULL,
    nationality text,
    date_of_birth date,
    passport_number text,
    passport_photo_url text,
    phone text,
    email text,
    is_primary boolean DEFAULT false,
    created_at timestamp with time zone DEFAULT now(),
    gender text,
    CONSTRAINT booking_guests_gender_chk CHECK (((gender IS NULL) OR (gender = ANY (ARRAY['M'::text, 'F'::text]))))
);


--
-- Name: bookings; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.bookings (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    booking_ref text NOT NULL,
    property_id uuid,
    guest_id uuid,
    room_id uuid,
    bed_id uuid,
    check_in_date date NOT NULL,
    check_out_date date NOT NULL,
    nights integer,
    room_type public.room_type,
    total_amount numeric(10,2) DEFAULT 0 NOT NULL,
    paid_amount numeric(10,2) DEFAULT 0 NOT NULL,
    payment_status public.payment_status DEFAULT 'pending'::public.payment_status NOT NULL,
    booking_source public.booking_source DEFAULT 'direct'::public.booking_source NOT NULL,
    status public.booking_status DEFAULT 'confirmed'::public.booking_status NOT NULL,
    digital_signature text,
    rules_accepted_at timestamp with time zone,
    actual_check_in_at timestamp with time zone,
    actual_check_out_at timestamp with time zone,
    notes text,
    created_at timestamp with time zone DEFAULT now(),
    ical_uid text,
    checkin_form_token text,
    checkin_form_sent_at timestamp with time zone,
    checkin_form_completed_at timestamp with time zone,
    num_guests integer DEFAULT 1,
    door_code text,
    ota_guest_name text,
    internal_notes text,
    agent_id uuid,
    agent_commission_amount numeric(10,2),
    agent_voucher_number text,
    booked_at date,
    rate_lines jsonb DEFAULT '[]'::jsonb,
    extra_fees jsonb DEFAULT '[]'::jsonb,
    cancellation_reason text,
    cancellation_notes text,
    cancelled_at timestamp with time zone,
    net_amount numeric(10,2),
    payout_id uuid,
    settled_at timestamp with time zone,
    ota_reservation_number text,
    housekeeper text,
    door_pin_expires_at timestamp with time zone,
    ttlock_passcode_id bigint,
    ttlock_lock_id bigint,
    hold_expires_at timestamp with time zone,
    lang text,
    special_requests text[] DEFAULT '{}'::text[] NOT NULL,
    vehicle_plates text[],
    is_complimentary boolean DEFAULT false NOT NULL,
    comp_reason text,
    comp_value numeric(10,2),
    party_id uuid,
    CONSTRAINT bookings_cancellation_reason_check CHECK (((cancellation_reason = ANY (ARRAY['CXL'::text, 'CXU'::text])) OR (cancellation_reason IS NULL))),
    CONSTRAINT bookings_comp_reason_check CHECK (((comp_reason IS NULL) OR (comp_reason = ANY (ARRAY['barter'::text, 'vip'::text, 'service_recovery'::text, 'owner'::text, 'staff'::text, 'other'::text])))),
    CONSTRAINT bookings_lang_check CHECK (((lang IS NULL) OR (lang = ANY (ARRAY['th'::text, 'en'::text, 'zh'::text])))),
    CONSTRAINT bookings_special_requests_check CHECK ((special_requests <@ ARRAY['early_checkin'::text, 'late_checkin'::text, 'late_checkout'::text, 'early_checkout'::text, 'extra_bed'::text, 'lower_bed'::text]))
);


--
-- Name: booking_passport_status; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.booking_passport_status WITH (security_invoker='true') AS
 SELECT b.id AS booking_id,
    b.num_guests AS expected_count,
    COALESCE(count(bg.id) FILTER (WHERE (bg.passport_photo_url IS NOT NULL)), (0)::bigint) AS uploaded_count,
        CASE
            WHEN ((b.num_guests IS NULL) OR (b.num_guests = 0)) THEN false
            WHEN (count(bg.id) FILTER (WHERE (bg.passport_photo_url IS NOT NULL)) >= b.num_guests) THEN true
            ELSE false
        END AS all_uploaded
   FROM (public.bookings b
     LEFT JOIN public.booking_guests bg ON ((bg.booking_id = b.id)))
  GROUP BY b.id, b.num_guests;


--
-- Name: campaigns; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.campaigns (
    key text NOT NULL,
    name text NOT NULL,
    property_slug text NOT NULL,
    face_value numeric(12,2) NOT NULL,
    price numeric(12,2) NOT NULL,
    stay_dows smallint[] DEFAULT '{}'::smallint[] NOT NULL,
    surcharge_dows smallint[] DEFAULT '{}'::smallint[] NOT NULL,
    surcharge_amount numeric(12,2) DEFAULT 0 NOT NULL,
    expires_on date NOT NULL,
    sales_open_at date NOT NULL,
    sales_close_at date NOT NULL,
    max_per_order smallint DEFAULT 10 NOT NULL,
    enabled boolean DEFAULT true NOT NULL,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now()
);


--
-- Name: cash_entries; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.cash_entries (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    property_id uuid,
    date date NOT NULL,
    direction text NOT NULL,
    amount numeric(12,2) NOT NULL,
    label text,
    note text,
    created_at timestamp with time zone DEFAULT now(),
    director text,
    booking_id uuid,
    slip_url text,
    CONSTRAINT cash_entries_direction_check CHECK ((direction = ANY (ARRAY['in'::text, 'out'::text])))
);


--
-- Name: chat_messages; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.chat_messages (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    booking_id uuid NOT NULL,
    property_id uuid,
    sender text NOT NULL,
    staff_id uuid,
    body text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    read_by_staff_at timestamp with time zone,
    read_by_guest_at timestamp with time zone,
    attachment_path text,
    attachment_type text,
    attachment_size integer,
    lang text,
    translation text,
    translation_lang text,
    CONSTRAINT chat_messages_body_check CHECK (((char_length(body) <= 2000) AND ((char_length(body) >= 1) OR (attachment_path IS NOT NULL)))),
    CONSTRAINT chat_messages_sender_check CHECK ((sender = ANY (ARRAY['guest'::text, 'staff'::text, 'auto'::text])))
);


--
-- Name: cleaning_reports; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.cleaning_reports (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    property_id uuid,
    housekeeper_id uuid,
    housekeeper_name text,
    report_date date DEFAULT CURRENT_DATE NOT NULL,
    supplies jsonb DEFAULT '{}'::jsonb NOT NULL,
    otteri_cost numeric(10,2),
    notes text,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: client_errors; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.client_errors (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    ref text NOT NULL,
    signature text NOT NULL,
    message text NOT NULL,
    path text NOT NULL,
    digest text,
    stack text,
    user_agent text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    resolved_at timestamp with time zone,
    auto_recovered boolean DEFAULT false NOT NULL
);


--
-- Name: daily_rates; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.daily_rates (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    property_id uuid NOT NULL,
    date date NOT NULL,
    price numeric(10,2),
    min_nights integer DEFAULT 1 NOT NULL,
    closed boolean DEFAULT false NOT NULL,
    updated_at timestamp with time zone DEFAULT now(),
    closed_source text,
    closed_ota boolean DEFAULT false NOT NULL
);


--
-- Name: document_attachments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.document_attachments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    entity_type text NOT NULL,
    entity_id uuid NOT NULL,
    path text NOT NULL,
    kind text DEFAULT 'other'::text NOT NULL,
    note text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT document_attachments_entity_type_check CHECK ((entity_type = ANY (ARRAY['expense'::text, 'booking'::text]))),
    CONSTRAINT document_attachments_kind_check CHECK ((kind = ANY (ARRAY['slip'::text, 'receipt'::text, 'tax_invoice'::text, 'other'::text])))
);


--
-- Name: email_campaigns; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.email_campaigns (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    subject text NOT NULL,
    segment text NOT NULL,
    status text DEFAULT 'draft'::text NOT NULL,
    created_by text,
    created_at timestamp with time zone DEFAULT now(),
    started_at timestamp with time zone,
    finished_at timestamp with time zone,
    CONSTRAINT email_campaigns_status_check CHECK ((status = ANY (ARRAY['draft'::text, 'sending'::text, 'sent'::text, 'cancelled'::text])))
);


--
-- Name: email_optouts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.email_optouts (
    email text NOT NULL,
    reason text,
    campaign_id uuid,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: email_recipients; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.email_recipients (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    campaign_id uuid NOT NULL,
    guest_id uuid,
    email text NOT NULL,
    name text,
    token text DEFAULT encode(extensions.gen_random_bytes(16), 'hex'::text) NOT NULL,
    status text DEFAULT 'queued'::text NOT NULL,
    provider_id text,
    error text,
    sent_at timestamp with time zone,
    delivered_at timestamp with time zone,
    opened_at timestamp with time zone,
    clicked_at timestamp with time zone,
    click_count integer DEFAULT 0 NOT NULL,
    converted_at timestamp with time zone,
    order_ref text,
    created_at timestamp with time zone DEFAULT now(),
    CONSTRAINT email_recipients_status_check CHECK ((status = ANY (ARRAY['queued'::text, 'sent'::text, 'delivered'::text, 'bounced'::text, 'complained'::text, 'failed'::text, 'skipped'::text])))
);


--
-- Name: expense_bill_reads; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.expense_bill_reads (
    receipt_id text NOT NULL,
    source_sig text NOT NULL,
    kind text,
    vendor_on_bill text,
    vendor_tax_id text,
    document_no text,
    document_date date,
    total numeric(14,2),
    verdict text,
    suggested_vendor text,
    confidence text,
    reason text,
    error text,
    model text,
    read_at timestamp with time zone DEFAULT now() NOT NULL,
    taxable numeric(14,2),
    vat numeric(14,2),
    CONSTRAINT expense_bill_reads_confidence_check CHECK ((confidence = ANY (ARRAY['high'::text, 'medium'::text, 'low'::text]))),
    CONSTRAINT expense_bill_reads_verdict_check CHECK ((verdict = ANY (ARRAY['match'::text, 'spelling'::text, 'different'::text, 'unreadable'::text])))
);


--
-- Name: expense_categories; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.expense_categories (
    receipt_id text NOT NULL,
    input_sig text NOT NULL,
    ai_category text,
    ai_confidence text,
    ai_reason text,
    model text,
    ai_at timestamp with time zone,
    final_category text,
    decided_by text,
    decided_at timestamp with time zone,
    CONSTRAINT expense_categories_ai_confidence_check CHECK ((ai_confidence = ANY (ARRAY['high'::text, 'medium'::text, 'low'::text])))
);


--
-- Name: expense_reviews; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.expense_reviews (
    receipt_id text NOT NULL,
    issue_code text NOT NULL,
    status text NOT NULL,
    note text,
    signature text NOT NULL,
    updated_by text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT expense_reviews_status_check CHECK ((status = ANY (ARRAY['open'::text, 'fixed'::text, 'confirmed'::text, 'delete'::text])))
);


--
-- Name: expenses; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.expenses (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    property_id uuid,
    date date NOT NULL,
    category text NOT NULL,
    amount numeric(10,2) NOT NULL,
    vendor text,
    note text,
    created_by uuid,
    created_at timestamp with time zone DEFAULT now(),
    booking_id uuid,
    receipt_url text,
    paid_by text DEFAULT 'bank'::text
);


--
-- Name: folio_transactions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.folio_transactions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    booking_id uuid NOT NULL,
    property_id uuid,
    posted_date date DEFAULT ((now() AT TIME ZONE 'Asia/Bangkok'::text))::date NOT NULL,
    kind text NOT NULL,
    type text NOT NULL,
    description text,
    amount numeric(12,2) NOT NULL,
    slip_url text,
    note text,
    cash_entry_id uuid,
    ref text,
    created_by text,
    created_at timestamp with time zone DEFAULT now(),
    CONSTRAINT folio_transactions_amount_check CHECK ((amount >= (0)::numeric)),
    CONSTRAINT folio_transactions_kind_check CHECK ((kind = ANY (ARRAY['charge'::text, 'settlement'::text])))
);


--
-- Name: guest_notices; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.guest_notices (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    property_id uuid NOT NULL,
    title_th text NOT NULL,
    body_th text NOT NULL,
    title_en text,
    body_en text,
    title_zh text,
    body_zh text,
    target text DEFAULT 'all'::text NOT NULL,
    room_types text[] DEFAULT '{}'::text[] NOT NULL,
    unit_ids uuid[] DEFAULT '{}'::uuid[] NOT NULL,
    tone text DEFAULT 'info'::text NOT NULL,
    starts_on date,
    ends_on date,
    active boolean DEFAULT true NOT NULL,
    sort integer DEFAULT 0 NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT guest_notices_target_check CHECK ((target = ANY (ARRAY['all'::text, 'type'::text, 'unit'::text]))),
    CONSTRAINT guest_notices_tone_check CHECK ((tone = ANY (ARRAY['info'::text, 'warning'::text, 'lock'::text])))
);


--
-- Name: guests; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.guests (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    full_name text NOT NULL,
    nationality text,
    date_of_birth date,
    passport_number text,
    phone text,
    email text,
    tm30_consent boolean DEFAULT false,
    created_at timestamp with time zone DEFAULT now(),
    gender text,
    is_vip boolean DEFAULT false NOT NULL,
    notes text,
    CONSTRAINT guests_gender_chk CHECK (((gender IS NULL) OR (gender = ANY (ARRAY['M'::text, 'F'::text]))))
);


--
-- Name: housekeeper_login_attempts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.housekeeper_login_attempts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    pin_tried text,
    ip_address text,
    user_agent text,
    success boolean NOT NULL,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: housekeepers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.housekeepers (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    pin text NOT NULL,
    phone text,
    active boolean DEFAULT true NOT NULL,
    property_ids uuid[] DEFAULT '{}'::uuid[],
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    CONSTRAINT housekeepers_pin_check CHECK ((pin ~ '^[0-9]{4}$'::text))
);


--
-- Name: housekeeping_days; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.housekeeping_days (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    property_id uuid NOT NULL,
    day date NOT NULL,
    housekeeper text,
    linen text,
    note text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_by text
);


--
-- Name: key_box_rotations; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.key_box_rotations (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    property_id uuid NOT NULL,
    month text NOT NULL,
    codes jsonb NOT NULL,
    generated_at timestamp with time zone DEFAULT now(),
    generated_by uuid,
    applied_at timestamp with time zone,
    applied_by uuid,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: laundry_batches; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.laundry_batches (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    property_id uuid NOT NULL,
    vendor text NOT NULL,
    sent_date date NOT NULL,
    sent_by text NOT NULL,
    sent_signature text NOT NULL,
    sent_at timestamp with time zone DEFAULT now(),
    status text DEFAULT 'sent'::text NOT NULL,
    returned_date date,
    received_by text,
    received_signature text,
    returned_at timestamp with time zone,
    verified_at timestamp with time zone,
    verified_by text,
    verify_note text,
    items jsonb DEFAULT '{}'::jsonb NOT NULL,
    note text,
    created_at timestamp with time zone DEFAULT now(),
    bill_photo_url text,
    bill_id uuid,
    CONSTRAINT laundry_batches_status_check CHECK ((status = ANY (ARRAY['sent'::text, 'returned'::text, 'verified'::text]))),
    CONSTRAINT laundry_batches_vendor_check CHECK ((vendor = ANY (ARRAY['jj_laundry'::text, 'everyday'::text]))),
    CONSTRAINT laundry_return_complete CHECK (((status = 'sent'::text) OR ((returned_date IS NOT NULL) AND (received_by IS NOT NULL) AND (received_signature IS NOT NULL)))),
    CONSTRAINT laundry_verify_complete CHECK (((status <> 'verified'::text) OR ((verified_at IS NOT NULL) AND (verified_by IS NOT NULL))))
);


--
-- Name: laundry_bills; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.laundry_bills (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    property_id uuid NOT NULL,
    vendor text NOT NULL,
    ref text,
    bill_date date NOT NULL,
    amount_ours numeric(12,2) DEFAULT 0 NOT NULL,
    amount_billed numeric(12,2),
    status text DEFAULT 'open'::text NOT NULL,
    paid_at timestamp with time zone,
    paid_by text,
    paid_method text,
    note text,
    created_by text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT laundry_bill_paid_complete CHECK (((status <> 'paid'::text) OR (paid_at IS NOT NULL))),
    CONSTRAINT laundry_bills_status_check CHECK ((status = ANY (ARRAY['open'::text, 'paid'::text, 'void'::text]))),
    CONSTRAINT laundry_bills_vendor_check CHECK ((vendor = ANY (ARRAY['jj_laundry'::text, 'everyday'::text])))
);


--
-- Name: lockers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.lockers (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    property_id uuid,
    locker_number text NOT NULL,
    floor integer,
    location text,
    current_code text,
    code_valid_until timestamp with time zone,
    status public.locker_status DEFAULT 'available'::public.locker_status NOT NULL,
    booking_id uuid,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: lost_items; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.lost_items (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    property_id uuid NOT NULL,
    item text NOT NULL,
    found_place text,
    room_id uuid,
    bed_id uuid,
    found_on date DEFAULT ((now() AT TIME ZONE 'Asia/Bangkok'::text))::date NOT NULL,
    found_by_housekeeper uuid,
    found_by text NOT NULL,
    stored_at text,
    photo_path text,
    status text DEFAULT 'stored'::text NOT NULL,
    claimed_at timestamp with time zone,
    claimed_by text,
    claimed_note text,
    booking_id uuid,
    note text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT lost_item_claimed_complete CHECK (((status <> 'claimed'::text) OR (claimed_at IS NOT NULL))),
    CONSTRAINT lost_items_status_check CHECK ((status = ANY (ARRAY['stored'::text, 'claimed'::text, 'discarded'::text])))
);


--
-- Name: payment_intents; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.payment_intents (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    booking_id uuid,
    property_id uuid,
    provider text DEFAULT 'promptpay'::text NOT NULL,
    purpose text,
    partner_txn_ref text NOT NULL,
    amount numeric(12,2) NOT NULL,
    currency text DEFAULT 'THB'::text NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    qr_payload text,
    qr_image_url text,
    kbank_qr_id text,
    kbank_txn_no text,
    paid_amount numeric(12,2),
    paid_at timestamp with time zone,
    expires_at timestamp with time zone,
    raw_response jsonb,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    checkout_url text,
    provider_ref text,
    booking_ids uuid[] DEFAULT '{}'::uuid[] NOT NULL
);


--
-- Name: payments; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.payments (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    booking_id uuid,
    amount numeric(10,2) NOT NULL,
    method public.payment_method NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    reference text,
    notes text,
    paid_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: payouts; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.payouts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    property_id uuid,
    source text,
    payout_date date NOT NULL,
    amount numeric(12,2) NOT NULL,
    reference text,
    note text,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: properties; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.properties (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    name text NOT NULL,
    slug text NOT NULL,
    address text,
    phone text,
    wifi_name text,
    active boolean DEFAULT true,
    created_at timestamp with time zone DEFAULT now(),
    property_type text DEFAULT 'hostel'::text,
    description text,
    airbnb_ical_url text,
    booking_com_ical_url text,
    agoda_ical_url text,
    ical_last_sync_at timestamp with time zone,
    base_price_per_night numeric(10,2),
    line_id text,
    email text,
    website text,
    instagram text,
    check_in_time text DEFAULT '15:00'::text,
    check_out_time text DEFAULT '12:00'::text,
    quiet_hours_from text DEFAULT '22:00'::text,
    quiet_hours_to text DEFAULT '08:00'::text,
    channel_prices jsonb DEFAULT '{}'::jsonb,
    rate_weekend numeric(10,2),
    rate_peaks jsonb DEFAULT '[]'::jsonb NOT NULL,
    cleaning_fee numeric(10,2) DEFAULT 350 NOT NULL,
    trip_com_ical_url text,
    lockbox_code text,
    wifi_password text,
    maps_url text,
    sasani_enabled boolean DEFAULT false NOT NULL,
    sasani_daily_limit integer DEFAULT 300 NOT NULL,
    sasani_usage_day date,
    sasani_usage_count integer DEFAULT 0 NOT NULL,
    sasani_notes text,
    CONSTRAINT properties_sasani_daily_limit_check CHECK (((sasani_daily_limit >= 0) AND (sasani_daily_limit <= 5000)))
);


--
-- Name: push_keys; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.push_keys (
    id integer DEFAULT 1 NOT NULL,
    public_key text NOT NULL,
    private_key text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT push_keys_id_check CHECK ((id = 1))
);


--
-- Name: push_subscriptions; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.push_subscriptions (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    endpoint text NOT NULL,
    p256dh text NOT NULL,
    auth text NOT NULL,
    staff_id uuid,
    housekeeper_id uuid,
    label text,
    topics text[] DEFAULT ARRAY['booking'::text, 'checkin'::text, 'cleaning'::text, 'checkout'::text, 'urgent'::text] NOT NULL,
    user_agent text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    last_sent_at timestamp with time zone,
    booking_id uuid
);


--
-- Name: report_commentary; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.report_commentary (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    scope text NOT NULL,
    month text NOT NULL,
    happened text,
    why text,
    actions text,
    prepared_by text,
    prepared_on date,
    updated_by uuid,
    updated_at timestamp with time zone DEFAULT now(),
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: room_cleaning_log; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.room_cleaning_log (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    room_id uuid NOT NULL,
    property_id uuid,
    from_status text,
    to_status text NOT NULL,
    staff_id uuid,
    staff_email text,
    notes text,
    created_at timestamp with time zone DEFAULT now(),
    housekeeper_id uuid,
    housekeeper_name text,
    bed_id uuid
);


--
-- Name: room_ical_feeds; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.room_ical_feeds (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    room_id uuid NOT NULL,
    source text NOT NULL,
    url text NOT NULL,
    last_sync_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT room_ical_feeds_source_check CHECK ((source = ANY (ARRAY['booking_com'::text, 'airbnb'::text, 'agoda'::text, 'trip_com'::text])))
);


--
-- Name: rooms; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.rooms (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    property_id uuid,
    room_number text NOT NULL,
    floor integer NOT NULL,
    type public.room_type NOT NULL,
    capacity integer DEFAULT 4 NOT NULL,
    price_per_night numeric(10,2) NOT NULL,
    active boolean DEFAULT true,
    created_at timestamp with time zone DEFAULT now(),
    clean_status text DEFAULT 'clean'::text NOT NULL,
    clean_updated_at timestamp with time zone DEFAULT now(),
    clean_updated_by uuid,
    housekeeping_notes text,
    key_box_code text,
    bed_info text,
    description text,
    ota_allotment integer,
    photos jsonb DEFAULT '[]'::jsonb NOT NULL,
    amenities jsonb DEFAULT '[]'::jsonb NOT NULL,
    key_box_number text,
    CONSTRAINT rooms_clean_status_check CHECK ((clean_status = ANY (ARRAY['clean'::text, 'dirty'::text, 'cleaning'::text, 'inspection'::text, 'out_of_order'::text, 'out_of_service'::text, 'maintenance'::text])))
);


--
-- Name: sasani_daily; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.sasani_daily (
    property_id uuid NOT NULL,
    day date NOT NULL,
    event text NOT NULL,
    count integer DEFAULT 0 NOT NULL
);


--
-- Name: staff; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.staff (
    id uuid NOT NULL,
    full_name text NOT NULL,
    email text NOT NULL,
    phone text,
    role text DEFAULT 'staff'::text NOT NULL,
    permissions jsonb DEFAULT '{}'::jsonb,
    property_ids uuid[] DEFAULT '{}'::uuid[],
    active boolean DEFAULT true,
    last_login_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now(),
    updated_at timestamp with time zone DEFAULT now(),
    CONSTRAINT staff_role_check CHECK ((role = ANY (ARRAY['owner'::text, 'manager'::text, 'staff'::text, 'housekeeper'::text])))
);


--
-- Name: staff_activity_log; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.staff_activity_log (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    staff_id uuid,
    staff_email text,
    action text NOT NULL,
    target_type text,
    target_id text,
    meta jsonb DEFAULT '{}'::jsonb,
    ip_address text,
    user_agent text,
    created_at timestamp with time zone DEFAULT now()
);


--
-- Name: unit_closures; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.unit_closures (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    unit_id text NOT NULL,
    date date NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    source text
);


--
-- Name: unit_rates; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.unit_rates (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    room_id uuid NOT NULL,
    date date NOT NULL,
    price numeric NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);


--
-- Name: vouchers; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public.vouchers (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    code text NOT NULL,
    campaign text DEFAULT '11.11'::text NOT NULL,
    property_id uuid NOT NULL,
    room_id uuid,
    nights integer DEFAULT 1 NOT NULL,
    beds integer DEFAULT 1 NOT NULL,
    face_value numeric(12,2) NOT NULL,
    price_paid numeric(12,2) NOT NULL,
    buyer_name text NOT NULL,
    buyer_email text NOT NULL,
    buyer_phone text,
    order_ref text NOT NULL,
    payment_intent_id uuid,
    status text DEFAULT 'pending'::text NOT NULL,
    paid_at timestamp with time zone,
    expires_on date NOT NULL,
    stay_dows smallint[] DEFAULT '{7,1,2,3,4}'::smallint[] NOT NULL,
    redeemed_at timestamp with time zone,
    booking_id uuid,
    note text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    surcharge_dows smallint[] DEFAULT '{}'::smallint[] NOT NULL,
    surcharge_amount numeric(12,2) DEFAULT 0 NOT NULL,
    CONSTRAINT voucher_paid_when_active CHECK (((status = ANY (ARRAY['pending'::text, 'cancelled'::text])) OR (paid_at IS NOT NULL))),
    CONSTRAINT voucher_redeemed_complete CHECK (((status <> 'redeemed'::text) OR ((redeemed_at IS NOT NULL) AND (booking_id IS NOT NULL)))),
    CONSTRAINT vouchers_beds_check CHECK ((beds > 0)),
    CONSTRAINT vouchers_nights_check CHECK ((nights > 0)),
    CONSTRAINT vouchers_price_paid_check CHECK ((price_paid >= (0)::numeric)),
    CONSTRAINT vouchers_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'active'::text, 'redeemed'::text, 'expired'::text, 'cancelled'::text])))
);


--
-- Name: agent_login_attempts agent_login_attempts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agent_login_attempts
    ADD CONSTRAINT agent_login_attempts_pkey PRIMARY KEY (id);


--
-- Name: agents agents_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.agents
    ADD CONSTRAINT agents_pkey PRIMARY KEY (id);


--
-- Name: beds beds_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.beds
    ADD CONSTRAINT beds_pkey PRIMARY KEY (id);


--
-- Name: beds beds_room_id_bed_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.beds
    ADD CONSTRAINT beds_room_id_bed_code_key UNIQUE (room_id, bed_code);


--
-- Name: booking_counters booking_counters_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.booking_counters
    ADD CONSTRAINT booking_counters_pkey PRIMARY KEY (source);


--
-- Name: booking_emails booking_emails_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.booking_emails
    ADD CONSTRAINT booking_emails_pkey PRIMARY KEY (id);


--
-- Name: booking_guests booking_guests_booking_id_guest_index_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.booking_guests
    ADD CONSTRAINT booking_guests_booking_id_guest_index_key UNIQUE (booking_id, guest_index);


--
-- Name: booking_guests booking_guests_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.booking_guests
    ADD CONSTRAINT booking_guests_pkey PRIMARY KEY (id);


--
-- Name: bookings bookings_booking_ref_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bookings
    ADD CONSTRAINT bookings_booking_ref_key UNIQUE (booking_ref);


--
-- Name: bookings bookings_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bookings
    ADD CONSTRAINT bookings_pkey PRIMARY KEY (id);


--
-- Name: campaigns campaigns_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.campaigns
    ADD CONSTRAINT campaigns_pkey PRIMARY KEY (key);


--
-- Name: cash_entries cash_entries_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cash_entries
    ADD CONSTRAINT cash_entries_pkey PRIMARY KEY (id);


--
-- Name: chat_messages chat_messages_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.chat_messages
    ADD CONSTRAINT chat_messages_pkey PRIMARY KEY (id);


--
-- Name: cleaning_reports cleaning_reports_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cleaning_reports
    ADD CONSTRAINT cleaning_reports_pkey PRIMARY KEY (id);


--
-- Name: client_errors client_errors_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.client_errors
    ADD CONSTRAINT client_errors_pkey PRIMARY KEY (id);


--
-- Name: daily_rates daily_rates_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.daily_rates
    ADD CONSTRAINT daily_rates_pkey PRIMARY KEY (id);


--
-- Name: daily_rates daily_rates_property_id_date_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.daily_rates
    ADD CONSTRAINT daily_rates_property_id_date_key UNIQUE (property_id, date);


--
-- Name: document_attachments document_attachments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.document_attachments
    ADD CONSTRAINT document_attachments_pkey PRIMARY KEY (id);


--
-- Name: email_campaigns email_campaigns_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_campaigns
    ADD CONSTRAINT email_campaigns_pkey PRIMARY KEY (id);


--
-- Name: email_optouts email_optouts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_optouts
    ADD CONSTRAINT email_optouts_pkey PRIMARY KEY (email);


--
-- Name: email_recipients email_recipients_campaign_id_email_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_recipients
    ADD CONSTRAINT email_recipients_campaign_id_email_key UNIQUE (campaign_id, email);


--
-- Name: email_recipients email_recipients_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_recipients
    ADD CONSTRAINT email_recipients_pkey PRIMARY KEY (id);


--
-- Name: email_recipients email_recipients_token_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_recipients
    ADD CONSTRAINT email_recipients_token_key UNIQUE (token);


--
-- Name: expense_bill_reads expense_bill_reads_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.expense_bill_reads
    ADD CONSTRAINT expense_bill_reads_pkey PRIMARY KEY (receipt_id);


--
-- Name: expense_categories expense_categories_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.expense_categories
    ADD CONSTRAINT expense_categories_pkey PRIMARY KEY (receipt_id);


--
-- Name: expense_reviews expense_reviews_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.expense_reviews
    ADD CONSTRAINT expense_reviews_pkey PRIMARY KEY (receipt_id, issue_code);


--
-- Name: expenses expenses_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.expenses
    ADD CONSTRAINT expenses_pkey PRIMARY KEY (id);


--
-- Name: folio_transactions folio_transactions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.folio_transactions
    ADD CONSTRAINT folio_transactions_pkey PRIMARY KEY (id);


--
-- Name: guest_notices guest_notices_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.guest_notices
    ADD CONSTRAINT guest_notices_pkey PRIMARY KEY (id);


--
-- Name: guests guests_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.guests
    ADD CONSTRAINT guests_pkey PRIMARY KEY (id);


--
-- Name: housekeeper_login_attempts housekeeper_login_attempts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.housekeeper_login_attempts
    ADD CONSTRAINT housekeeper_login_attempts_pkey PRIMARY KEY (id);


--
-- Name: housekeepers housekeepers_pin_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.housekeepers
    ADD CONSTRAINT housekeepers_pin_key UNIQUE (pin);


--
-- Name: housekeepers housekeepers_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.housekeepers
    ADD CONSTRAINT housekeepers_pkey PRIMARY KEY (id);


--
-- Name: housekeeping_days housekeeping_days_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.housekeeping_days
    ADD CONSTRAINT housekeeping_days_pkey PRIMARY KEY (id);


--
-- Name: housekeeping_days housekeeping_days_property_id_day_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.housekeeping_days
    ADD CONSTRAINT housekeeping_days_property_id_day_key UNIQUE (property_id, day);


--
-- Name: key_box_rotations key_box_rotations_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.key_box_rotations
    ADD CONSTRAINT key_box_rotations_pkey PRIMARY KEY (id);


--
-- Name: key_box_rotations key_box_rotations_property_id_month_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.key_box_rotations
    ADD CONSTRAINT key_box_rotations_property_id_month_key UNIQUE (property_id, month);


--
-- Name: laundry_batches laundry_batches_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.laundry_batches
    ADD CONSTRAINT laundry_batches_pkey PRIMARY KEY (id);


--
-- Name: laundry_bills laundry_bills_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.laundry_bills
    ADD CONSTRAINT laundry_bills_pkey PRIMARY KEY (id);


--
-- Name: lockers lockers_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lockers
    ADD CONSTRAINT lockers_pkey PRIMARY KEY (id);


--
-- Name: lockers lockers_property_id_locker_number_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lockers
    ADD CONSTRAINT lockers_property_id_locker_number_key UNIQUE (property_id, locker_number);


--
-- Name: lost_items lost_items_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lost_items
    ADD CONSTRAINT lost_items_pkey PRIMARY KEY (id);


--
-- Name: payment_intents payment_intents_partner_txn_ref_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payment_intents
    ADD CONSTRAINT payment_intents_partner_txn_ref_key UNIQUE (partner_txn_ref);


--
-- Name: payment_intents payment_intents_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payment_intents
    ADD CONSTRAINT payment_intents_pkey PRIMARY KEY (id);


--
-- Name: payments payments_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payments
    ADD CONSTRAINT payments_pkey PRIMARY KEY (id);


--
-- Name: payouts payouts_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payouts
    ADD CONSTRAINT payouts_pkey PRIMARY KEY (id);


--
-- Name: properties properties_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.properties
    ADD CONSTRAINT properties_pkey PRIMARY KEY (id);


--
-- Name: properties properties_slug_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.properties
    ADD CONSTRAINT properties_slug_key UNIQUE (slug);


--
-- Name: push_keys push_keys_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.push_keys
    ADD CONSTRAINT push_keys_pkey PRIMARY KEY (id);


--
-- Name: push_subscriptions push_subscriptions_endpoint_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.push_subscriptions
    ADD CONSTRAINT push_subscriptions_endpoint_key UNIQUE (endpoint);


--
-- Name: push_subscriptions push_subscriptions_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.push_subscriptions
    ADD CONSTRAINT push_subscriptions_pkey PRIMARY KEY (id);


--
-- Name: report_commentary report_commentary_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.report_commentary
    ADD CONSTRAINT report_commentary_pkey PRIMARY KEY (id);


--
-- Name: report_commentary report_commentary_scope_month_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.report_commentary
    ADD CONSTRAINT report_commentary_scope_month_key UNIQUE (scope, month);


--
-- Name: room_cleaning_log room_cleaning_log_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.room_cleaning_log
    ADD CONSTRAINT room_cleaning_log_pkey PRIMARY KEY (id);


--
-- Name: room_ical_feeds room_ical_feeds_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.room_ical_feeds
    ADD CONSTRAINT room_ical_feeds_pkey PRIMARY KEY (id);


--
-- Name: room_ical_feeds room_ical_feeds_room_id_source_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.room_ical_feeds
    ADD CONSTRAINT room_ical_feeds_room_id_source_key UNIQUE (room_id, source);


--
-- Name: rooms rooms_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.rooms
    ADD CONSTRAINT rooms_pkey PRIMARY KEY (id);


--
-- Name: rooms rooms_property_id_room_number_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.rooms
    ADD CONSTRAINT rooms_property_id_room_number_key UNIQUE (property_id, room_number);


--
-- Name: sasani_daily sasani_daily_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sasani_daily
    ADD CONSTRAINT sasani_daily_pkey PRIMARY KEY (property_id, day, event);


--
-- Name: staff_activity_log staff_activity_log_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.staff_activity_log
    ADD CONSTRAINT staff_activity_log_pkey PRIMARY KEY (id);


--
-- Name: staff staff_email_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.staff
    ADD CONSTRAINT staff_email_key UNIQUE (email);


--
-- Name: staff staff_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.staff
    ADD CONSTRAINT staff_pkey PRIMARY KEY (id);


--
-- Name: unit_closures unit_closures_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.unit_closures
    ADD CONSTRAINT unit_closures_pkey PRIMARY KEY (id);


--
-- Name: unit_closures unit_closures_unit_id_date_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.unit_closures
    ADD CONSTRAINT unit_closures_unit_id_date_key UNIQUE (unit_id, date);


--
-- Name: unit_rates unit_rates_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.unit_rates
    ADD CONSTRAINT unit_rates_pkey PRIMARY KEY (id);


--
-- Name: unit_rates unit_rates_room_id_date_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.unit_rates
    ADD CONSTRAINT unit_rates_room_id_date_key UNIQUE (room_id, date);


--
-- Name: vouchers vouchers_code_key; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vouchers
    ADD CONSTRAINT vouchers_code_key UNIQUE (code);


--
-- Name: vouchers vouchers_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vouchers
    ADD CONSTRAINT vouchers_pkey PRIMARY KEY (id);


--
-- Name: bookings_vehicle_plates_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX bookings_vehicle_plates_idx ON public.bookings USING gin (vehicle_plates);


--
-- Name: cash_entries_booking_id_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX cash_entries_booking_id_idx ON public.cash_entries USING btree (booking_id);


--
-- Name: chat_messages_booking_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX chat_messages_booking_idx ON public.chat_messages USING btree (booking_id, created_at);


--
-- Name: chat_messages_recent_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX chat_messages_recent_idx ON public.chat_messages USING btree (created_at DESC);


--
-- Name: chat_messages_unread_staff_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX chat_messages_unread_staff_idx ON public.chat_messages USING btree (booking_id) WHERE ((sender = 'guest'::text) AND (read_by_staff_at IS NULL));


--
-- Name: client_errors_open_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX client_errors_open_idx ON public.client_errors USING btree (created_at DESC) WHERE (resolved_at IS NULL);


--
-- Name: client_errors_signature_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX client_errors_signature_idx ON public.client_errors USING btree (signature);


--
-- Name: idx_activity_action; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_activity_action ON public.staff_activity_log USING btree (action, created_at DESC);


--
-- Name: idx_activity_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_activity_created ON public.staff_activity_log USING btree (created_at DESC);


--
-- Name: idx_activity_staff; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_activity_staff ON public.staff_activity_log USING btree (staff_id, created_at DESC);


--
-- Name: idx_agent_attempts_ip; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_agent_attempts_ip ON public.agent_login_attempts USING btree (ip_address, created_at DESC);


--
-- Name: idx_agents_access_code; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX idx_agents_access_code ON public.agents USING btree (access_code) WHERE (access_code IS NOT NULL);


--
-- Name: idx_agents_active; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_agents_active ON public.agents USING btree (active);


--
-- Name: idx_agents_name; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_agents_name ON public.agents USING btree (name);


--
-- Name: idx_beds_clean_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_beds_clean_status ON public.beds USING btree (room_id, clean_status);


--
-- Name: idx_booking_emails_booking; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_booking_emails_booking ON public.booking_emails USING btree (booking_id, created_at DESC);


--
-- Name: idx_booking_guests_booking; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_booking_guests_booking ON public.booking_guests USING btree (booking_id);


--
-- Name: idx_bookings_agent; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_bookings_agent ON public.bookings USING btree (agent_id);


--
-- Name: idx_bookings_booked_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_bookings_booked_at ON public.bookings USING btree (booked_at);


--
-- Name: idx_bookings_cancelled_at; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_bookings_cancelled_at ON public.bookings USING btree (cancelled_at) WHERE (cancelled_at IS NOT NULL);


--
-- Name: idx_bookings_checkin; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_bookings_checkin ON public.bookings USING btree (check_in_date);


--
-- Name: idx_bookings_complimentary; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_bookings_complimentary ON public.bookings USING btree (property_id, check_in_date) WHERE is_complimentary;


--
-- Name: idx_bookings_form_token; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX idx_bookings_form_token ON public.bookings USING btree (checkin_form_token) WHERE (checkin_form_token IS NOT NULL);


--
-- Name: idx_bookings_hold_expiry; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_bookings_hold_expiry ON public.bookings USING btree (hold_expires_at) WHERE (hold_expires_at IS NOT NULL);


--
-- Name: idx_bookings_ical_uid; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX idx_bookings_ical_uid ON public.bookings USING btree (ical_uid) WHERE (ical_uid IS NOT NULL);


--
-- Name: idx_bookings_party; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_bookings_party ON public.bookings USING btree (party_id) WHERE (party_id IS NOT NULL);


--
-- Name: idx_bookings_ref; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_bookings_ref ON public.bookings USING btree (booking_ref);


--
-- Name: idx_bookings_special_requests; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_bookings_special_requests ON public.bookings USING gin (special_requests);


--
-- Name: idx_bookings_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_bookings_status ON public.bookings USING btree (status);


--
-- Name: idx_cash_entries_prop_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_cash_entries_prop_date ON public.cash_entries USING btree (property_id, date);


--
-- Name: idx_clean_log_bed; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_clean_log_bed ON public.room_cleaning_log USING btree (bed_id);


--
-- Name: idx_clean_log_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_clean_log_created ON public.room_cleaning_log USING btree (created_at DESC);


--
-- Name: idx_clean_log_property; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_clean_log_property ON public.room_cleaning_log USING btree (property_id);


--
-- Name: idx_clean_log_room; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_clean_log_room ON public.room_cleaning_log USING btree (room_id);


--
-- Name: idx_cleaning_reports_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_cleaning_reports_created ON public.cleaning_reports USING btree (created_at DESC);


--
-- Name: idx_cleaning_reports_property; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_cleaning_reports_property ON public.cleaning_reports USING btree (property_id, report_date DESC);


--
-- Name: idx_daily_rates_closed_ota; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_daily_rates_closed_ota ON public.daily_rates USING btree (property_id, date) WHERE closed_ota;


--
-- Name: idx_daily_rates_prop_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_daily_rates_prop_date ON public.daily_rates USING btree (property_id, date);


--
-- Name: idx_doc_attach_entity; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_doc_attach_entity ON public.document_attachments USING btree (entity_type, entity_id);


--
-- Name: idx_email_recipients_campaign; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_email_recipients_campaign ON public.email_recipients USING btree (campaign_id, status);


--
-- Name: idx_email_recipients_provider; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_email_recipients_provider ON public.email_recipients USING btree (provider_id) WHERE (provider_id IS NOT NULL);


--
-- Name: idx_email_recipients_token; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_email_recipients_token ON public.email_recipients USING btree (token);


--
-- Name: idx_expenses_booking; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_expenses_booking ON public.expenses USING btree (booking_id);


--
-- Name: idx_expenses_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_expenses_date ON public.expenses USING btree (date);


--
-- Name: idx_expenses_property_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_expenses_property_date ON public.expenses USING btree (property_id, date);


--
-- Name: idx_folio_booking; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_folio_booking ON public.folio_transactions USING btree (booking_id);


--
-- Name: idx_guest_notices_property; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_guest_notices_property ON public.guest_notices USING btree (property_id, active);


--
-- Name: idx_guests_full_name; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_guests_full_name ON public.guests USING btree (lower(full_name));


--
-- Name: idx_guests_is_vip; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_guests_is_vip ON public.guests USING btree (is_vip) WHERE is_vip;


--
-- Name: idx_guests_passport; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_guests_passport ON public.guests USING btree (passport_number) WHERE (passport_number IS NOT NULL);


--
-- Name: idx_guests_phone; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_guests_phone ON public.guests USING btree (phone);


--
-- Name: idx_hk_attempts_created; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hk_attempts_created ON public.housekeeper_login_attempts USING btree (created_at DESC);


--
-- Name: idx_hk_attempts_ip; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hk_attempts_ip ON public.housekeeper_login_attempts USING btree (ip_address, created_at DESC);


--
-- Name: idx_hk_days_day; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_hk_days_day ON public.housekeeping_days USING btree (day);


--
-- Name: idx_housekeepers_active; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_housekeepers_active ON public.housekeepers USING btree (active);


--
-- Name: idx_housekeepers_pin; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_housekeepers_pin ON public.housekeepers USING btree (pin);


--
-- Name: idx_key_box_rotations_property_month; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_key_box_rotations_property_month ON public.key_box_rotations USING btree (property_id, month DESC);


--
-- Name: idx_laundry_batches_bill; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_laundry_batches_bill ON public.laundry_batches USING btree (bill_id) WHERE (bill_id IS NOT NULL);


--
-- Name: idx_laundry_batches_unbilled; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_laundry_batches_unbilled ON public.laundry_batches USING btree (property_id, sent_date) WHERE (bill_id IS NULL);


--
-- Name: idx_laundry_bills_open; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_laundry_bills_open ON public.laundry_bills USING btree (status, bill_date) WHERE (status = 'open'::text);


--
-- Name: idx_laundry_bills_prop; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_laundry_bills_prop ON public.laundry_bills USING btree (property_id, bill_date DESC);


--
-- Name: idx_laundry_open; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_laundry_open ON public.laundry_batches USING btree (property_id, status) WHERE (status = 'sent'::text);


--
-- Name: idx_laundry_prop_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_laundry_prop_date ON public.laundry_batches USING btree (property_id, sent_date DESC);


--
-- Name: idx_laundry_unverified; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_laundry_unverified ON public.laundry_batches USING btree (status, returned_date) WHERE (status = 'returned'::text);


--
-- Name: idx_lockers_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_lockers_status ON public.lockers USING btree (status);


--
-- Name: idx_lost_items_open; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_lost_items_open ON public.lost_items USING btree (found_on) WHERE (status = 'stored'::text);


--
-- Name: idx_lost_items_prop; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_lost_items_prop ON public.lost_items USING btree (property_id, found_on DESC);


--
-- Name: idx_payment_intents_booking; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_payment_intents_booking ON public.payment_intents USING btree (booking_id);


--
-- Name: idx_payment_intents_provider_ref; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_payment_intents_provider_ref ON public.payment_intents USING btree (provider_ref);


--
-- Name: idx_payment_intents_ref; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_payment_intents_ref ON public.payment_intents USING btree (partner_txn_ref);


--
-- Name: idx_payment_intents_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_payment_intents_status ON public.payment_intents USING btree (status);


--
-- Name: idx_payouts_property_date; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_payouts_property_date ON public.payouts USING btree (property_id, payout_date);


--
-- Name: idx_report_commentary_month; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_report_commentary_month ON public.report_commentary USING btree (month);


--
-- Name: idx_room_ical_feeds_room; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_room_ical_feeds_room ON public.room_ical_feeds USING btree (room_id);


--
-- Name: idx_rooms_clean_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_rooms_clean_status ON public.rooms USING btree (clean_status);


--
-- Name: idx_staff_email; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_staff_email ON public.staff USING btree (email);


--
-- Name: idx_staff_role; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_staff_role ON public.staff USING btree (role);


--
-- Name: idx_unit_closures; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_unit_closures ON public.unit_closures USING btree (unit_id, date);


--
-- Name: idx_unit_closures_source; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_unit_closures_source ON public.unit_closures USING btree (source);


--
-- Name: idx_unit_rates; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_unit_rates ON public.unit_rates USING btree (room_id, date);


--
-- Name: idx_vouchers_booking; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX idx_vouchers_booking ON public.vouchers USING btree (booking_id) WHERE (booking_id IS NOT NULL);


--
-- Name: idx_vouchers_buyer; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_vouchers_buyer ON public.vouchers USING btree (lower(buyer_email));


--
-- Name: idx_vouchers_code; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_vouchers_code ON public.vouchers USING btree (code);


--
-- Name: idx_vouchers_expiry; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_vouchers_expiry ON public.vouchers USING btree (expires_on) WHERE (status = 'active'::text);


--
-- Name: idx_vouchers_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_vouchers_status ON public.vouchers USING btree (campaign, status, created_at DESC);


--
-- Name: push_subscriptions_booking_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX push_subscriptions_booking_idx ON public.push_subscriptions USING btree (booking_id);


--
-- Name: push_subscriptions_hk_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX push_subscriptions_hk_idx ON public.push_subscriptions USING btree (housekeeper_id);


--
-- Name: push_subscriptions_staff_idx; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX push_subscriptions_staff_idx ON public.push_subscriptions USING btree (staff_id);


--
-- Name: uq_folio_room_night; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX uq_folio_room_night ON public.folio_transactions USING btree (booking_id, ref) WHERE (ref IS NOT NULL);


--
-- Name: agents agents_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER agents_updated_at BEFORE UPDATE ON public.agents FOR EACH ROW EXECUTE FUNCTION public.update_agents_updated_at();


--
-- Name: staff staff_updated_at; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER staff_updated_at BEFORE UPDATE ON public.staff FOR EACH ROW EXECUTE FUNCTION public.update_staff_updated_at();


--
-- Name: bookings trg_booking_checkout_dirty; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_booking_checkout_dirty AFTER UPDATE ON public.bookings FOR EACH ROW EXECUTE FUNCTION public.mark_room_dirty_on_checkout();


--
-- Name: bookings trg_no_double_book; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_no_double_book BEFORE INSERT OR UPDATE OF check_in_date, check_out_date, room_id, bed_id, status ON public.bookings FOR EACH ROW EXECUTE FUNCTION public.check_no_double_book();


--
-- Name: beds beds_room_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.beds
    ADD CONSTRAINT beds_room_id_fkey FOREIGN KEY (room_id) REFERENCES public.rooms(id) ON DELETE CASCADE;


--
-- Name: booking_emails booking_emails_booking_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.booking_emails
    ADD CONSTRAINT booking_emails_booking_id_fkey FOREIGN KEY (booking_id) REFERENCES public.bookings(id) ON DELETE CASCADE;


--
-- Name: booking_guests booking_guests_booking_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.booking_guests
    ADD CONSTRAINT booking_guests_booking_id_fkey FOREIGN KEY (booking_id) REFERENCES public.bookings(id) ON DELETE CASCADE;


--
-- Name: bookings bookings_agent_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bookings
    ADD CONSTRAINT bookings_agent_id_fkey FOREIGN KEY (agent_id) REFERENCES public.agents(id) ON DELETE SET NULL;


--
-- Name: bookings bookings_bed_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bookings
    ADD CONSTRAINT bookings_bed_id_fkey FOREIGN KEY (bed_id) REFERENCES public.beds(id);


--
-- Name: bookings bookings_guest_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bookings
    ADD CONSTRAINT bookings_guest_id_fkey FOREIGN KEY (guest_id) REFERENCES public.guests(id);


--
-- Name: bookings bookings_payout_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bookings
    ADD CONSTRAINT bookings_payout_id_fkey FOREIGN KEY (payout_id) REFERENCES public.payouts(id) ON DELETE SET NULL;


--
-- Name: bookings bookings_property_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bookings
    ADD CONSTRAINT bookings_property_id_fkey FOREIGN KEY (property_id) REFERENCES public.properties(id);


--
-- Name: bookings bookings_room_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.bookings
    ADD CONSTRAINT bookings_room_id_fkey FOREIGN KEY (room_id) REFERENCES public.rooms(id);


--
-- Name: cash_entries cash_entries_booking_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cash_entries
    ADD CONSTRAINT cash_entries_booking_id_fkey FOREIGN KEY (booking_id) REFERENCES public.bookings(id) ON DELETE SET NULL;


--
-- Name: cash_entries cash_entries_property_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cash_entries
    ADD CONSTRAINT cash_entries_property_id_fkey FOREIGN KEY (property_id) REFERENCES public.properties(id) ON DELETE CASCADE;


--
-- Name: chat_messages chat_messages_booking_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.chat_messages
    ADD CONSTRAINT chat_messages_booking_id_fkey FOREIGN KEY (booking_id) REFERENCES public.bookings(id) ON DELETE CASCADE;


--
-- Name: cleaning_reports cleaning_reports_housekeeper_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cleaning_reports
    ADD CONSTRAINT cleaning_reports_housekeeper_id_fkey FOREIGN KEY (housekeeper_id) REFERENCES public.housekeepers(id) ON DELETE SET NULL;


--
-- Name: cleaning_reports cleaning_reports_property_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.cleaning_reports
    ADD CONSTRAINT cleaning_reports_property_id_fkey FOREIGN KEY (property_id) REFERENCES public.properties(id) ON DELETE SET NULL;


--
-- Name: daily_rates daily_rates_property_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.daily_rates
    ADD CONSTRAINT daily_rates_property_id_fkey FOREIGN KEY (property_id) REFERENCES public.properties(id) ON DELETE CASCADE;


--
-- Name: email_optouts email_optouts_campaign_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_optouts
    ADD CONSTRAINT email_optouts_campaign_id_fkey FOREIGN KEY (campaign_id) REFERENCES public.email_campaigns(id) ON DELETE SET NULL;


--
-- Name: email_recipients email_recipients_campaign_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_recipients
    ADD CONSTRAINT email_recipients_campaign_id_fkey FOREIGN KEY (campaign_id) REFERENCES public.email_campaigns(id) ON DELETE CASCADE;


--
-- Name: email_recipients email_recipients_guest_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.email_recipients
    ADD CONSTRAINT email_recipients_guest_id_fkey FOREIGN KEY (guest_id) REFERENCES public.guests(id) ON DELETE SET NULL;


--
-- Name: expenses expenses_booking_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.expenses
    ADD CONSTRAINT expenses_booking_id_fkey FOREIGN KEY (booking_id) REFERENCES public.bookings(id) ON DELETE SET NULL;


--
-- Name: expenses expenses_property_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.expenses
    ADD CONSTRAINT expenses_property_id_fkey FOREIGN KEY (property_id) REFERENCES public.properties(id) ON DELETE SET NULL;


--
-- Name: folio_transactions folio_transactions_booking_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.folio_transactions
    ADD CONSTRAINT folio_transactions_booking_id_fkey FOREIGN KEY (booking_id) REFERENCES public.bookings(id) ON DELETE CASCADE;


--
-- Name: folio_transactions folio_transactions_cash_entry_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.folio_transactions
    ADD CONSTRAINT folio_transactions_cash_entry_id_fkey FOREIGN KEY (cash_entry_id) REFERENCES public.cash_entries(id) ON DELETE SET NULL;


--
-- Name: folio_transactions folio_transactions_property_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.folio_transactions
    ADD CONSTRAINT folio_transactions_property_id_fkey FOREIGN KEY (property_id) REFERENCES public.properties(id) ON DELETE SET NULL;


--
-- Name: guest_notices guest_notices_property_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.guest_notices
    ADD CONSTRAINT guest_notices_property_id_fkey FOREIGN KEY (property_id) REFERENCES public.properties(id) ON DELETE CASCADE;


--
-- Name: housekeeping_days housekeeping_days_property_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.housekeeping_days
    ADD CONSTRAINT housekeeping_days_property_id_fkey FOREIGN KEY (property_id) REFERENCES public.properties(id) ON DELETE CASCADE;


--
-- Name: key_box_rotations key_box_rotations_property_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.key_box_rotations
    ADD CONSTRAINT key_box_rotations_property_id_fkey FOREIGN KEY (property_id) REFERENCES public.properties(id) ON DELETE CASCADE;


--
-- Name: laundry_batches laundry_batches_bill_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.laundry_batches
    ADD CONSTRAINT laundry_batches_bill_id_fkey FOREIGN KEY (bill_id) REFERENCES public.laundry_bills(id) ON DELETE SET NULL;


--
-- Name: laundry_batches laundry_batches_property_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.laundry_batches
    ADD CONSTRAINT laundry_batches_property_id_fkey FOREIGN KEY (property_id) REFERENCES public.properties(id) ON DELETE CASCADE;


--
-- Name: laundry_bills laundry_bills_property_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.laundry_bills
    ADD CONSTRAINT laundry_bills_property_id_fkey FOREIGN KEY (property_id) REFERENCES public.properties(id) ON DELETE RESTRICT;


--
-- Name: lockers lockers_booking_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lockers
    ADD CONSTRAINT lockers_booking_id_fkey FOREIGN KEY (booking_id) REFERENCES public.bookings(id);


--
-- Name: lockers lockers_property_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lockers
    ADD CONSTRAINT lockers_property_id_fkey FOREIGN KEY (property_id) REFERENCES public.properties(id);


--
-- Name: lost_items lost_items_bed_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lost_items
    ADD CONSTRAINT lost_items_bed_id_fkey FOREIGN KEY (bed_id) REFERENCES public.beds(id) ON DELETE SET NULL;


--
-- Name: lost_items lost_items_booking_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lost_items
    ADD CONSTRAINT lost_items_booking_id_fkey FOREIGN KEY (booking_id) REFERENCES public.bookings(id) ON DELETE SET NULL;


--
-- Name: lost_items lost_items_found_by_housekeeper_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lost_items
    ADD CONSTRAINT lost_items_found_by_housekeeper_fkey FOREIGN KEY (found_by_housekeeper) REFERENCES public.housekeepers(id) ON DELETE SET NULL;


--
-- Name: lost_items lost_items_property_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lost_items
    ADD CONSTRAINT lost_items_property_id_fkey FOREIGN KEY (property_id) REFERENCES public.properties(id) ON DELETE RESTRICT;


--
-- Name: lost_items lost_items_room_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.lost_items
    ADD CONSTRAINT lost_items_room_id_fkey FOREIGN KEY (room_id) REFERENCES public.rooms(id) ON DELETE SET NULL;


--
-- Name: payment_intents payment_intents_booking_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payment_intents
    ADD CONSTRAINT payment_intents_booking_id_fkey FOREIGN KEY (booking_id) REFERENCES public.bookings(id) ON DELETE SET NULL;


--
-- Name: payments payments_booking_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payments
    ADD CONSTRAINT payments_booking_id_fkey FOREIGN KEY (booking_id) REFERENCES public.bookings(id) ON DELETE CASCADE;


--
-- Name: payouts payouts_property_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.payouts
    ADD CONSTRAINT payouts_property_id_fkey FOREIGN KEY (property_id) REFERENCES public.properties(id) ON DELETE SET NULL;


--
-- Name: push_subscriptions push_subscriptions_booking_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.push_subscriptions
    ADD CONSTRAINT push_subscriptions_booking_id_fkey FOREIGN KEY (booking_id) REFERENCES public.bookings(id) ON DELETE CASCADE;


--
-- Name: room_cleaning_log room_cleaning_log_bed_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.room_cleaning_log
    ADD CONSTRAINT room_cleaning_log_bed_id_fkey FOREIGN KEY (bed_id) REFERENCES public.beds(id) ON DELETE SET NULL;


--
-- Name: room_cleaning_log room_cleaning_log_housekeeper_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.room_cleaning_log
    ADD CONSTRAINT room_cleaning_log_housekeeper_id_fkey FOREIGN KEY (housekeeper_id) REFERENCES public.housekeepers(id) ON DELETE SET NULL;


--
-- Name: room_cleaning_log room_cleaning_log_property_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.room_cleaning_log
    ADD CONSTRAINT room_cleaning_log_property_id_fkey FOREIGN KEY (property_id) REFERENCES public.properties(id) ON DELETE SET NULL;


--
-- Name: room_cleaning_log room_cleaning_log_room_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.room_cleaning_log
    ADD CONSTRAINT room_cleaning_log_room_id_fkey FOREIGN KEY (room_id) REFERENCES public.rooms(id) ON DELETE CASCADE;


--
-- Name: room_cleaning_log room_cleaning_log_staff_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.room_cleaning_log
    ADD CONSTRAINT room_cleaning_log_staff_id_fkey FOREIGN KEY (staff_id) REFERENCES public.staff(id) ON DELETE SET NULL;


--
-- Name: room_ical_feeds room_ical_feeds_room_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.room_ical_feeds
    ADD CONSTRAINT room_ical_feeds_room_id_fkey FOREIGN KEY (room_id) REFERENCES public.rooms(id) ON DELETE CASCADE;


--
-- Name: rooms rooms_clean_updated_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.rooms
    ADD CONSTRAINT rooms_clean_updated_by_fkey FOREIGN KEY (clean_updated_by) REFERENCES public.staff(id) ON DELETE SET NULL;


--
-- Name: rooms rooms_property_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.rooms
    ADD CONSTRAINT rooms_property_id_fkey FOREIGN KEY (property_id) REFERENCES public.properties(id) ON DELETE CASCADE;


--
-- Name: sasani_daily sasani_daily_property_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.sasani_daily
    ADD CONSTRAINT sasani_daily_property_id_fkey FOREIGN KEY (property_id) REFERENCES public.properties(id) ON DELETE CASCADE;


--
-- Name: staff_activity_log staff_activity_log_staff_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.staff_activity_log
    ADD CONSTRAINT staff_activity_log_staff_id_fkey FOREIGN KEY (staff_id) REFERENCES public.staff(id) ON DELETE SET NULL;


--
-- Name: staff staff_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.staff
    ADD CONSTRAINT staff_id_fkey FOREIGN KEY (id) REFERENCES auth.users(id) ON DELETE CASCADE;


--
-- Name: unit_rates unit_rates_room_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.unit_rates
    ADD CONSTRAINT unit_rates_room_id_fkey FOREIGN KEY (room_id) REFERENCES public.rooms(id) ON DELETE CASCADE;


--
-- Name: vouchers vouchers_booking_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vouchers
    ADD CONSTRAINT vouchers_booking_id_fkey FOREIGN KEY (booking_id) REFERENCES public.bookings(id) ON DELETE SET NULL;


--
-- Name: vouchers vouchers_payment_intent_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vouchers
    ADD CONSTRAINT vouchers_payment_intent_id_fkey FOREIGN KEY (payment_intent_id) REFERENCES public.payment_intents(id) ON DELETE SET NULL;


--
-- Name: vouchers vouchers_property_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vouchers
    ADD CONSTRAINT vouchers_property_id_fkey FOREIGN KEY (property_id) REFERENCES public.properties(id) ON DELETE RESTRICT;


--
-- Name: vouchers vouchers_room_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public.vouchers
    ADD CONSTRAINT vouchers_room_id_fkey FOREIGN KEY (room_id) REFERENCES public.rooms(id) ON DELETE SET NULL;


--
-- Name: agents; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.agents ENABLE ROW LEVEL SECURITY;

--
-- Name: beds; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.beds ENABLE ROW LEVEL SECURITY;

--
-- Name: beds beds_public_read; Type: POLICY; Schema: public; Owner: -
--



--
-- Name: booking_emails; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.booking_emails ENABLE ROW LEVEL SECURITY;

--
-- Name: booking_guests; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.booking_guests ENABLE ROW LEVEL SECURITY;

--
-- Name: booking_guests booking_guests_service_all; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY booking_guests_service_all ON public.booking_guests USING ((auth.role() = 'service_role'::text)) WITH CHECK ((auth.role() = 'service_role'::text));


--
-- Name: chat_messages; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.chat_messages ENABLE ROW LEVEL SECURITY;

--
-- Name: client_errors; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.client_errors ENABLE ROW LEVEL SECURITY;

--
-- Name: document_attachments; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.document_attachments ENABLE ROW LEVEL SECURITY;

--
-- Name: expense_bill_reads; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.expense_bill_reads ENABLE ROW LEVEL SECURITY;

--
-- Name: expense_categories; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.expense_categories ENABLE ROW LEVEL SECURITY;

--
-- Name: expense_reviews; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.expense_reviews ENABLE ROW LEVEL SECURITY;

--
-- Name: guest_notices; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.guest_notices ENABLE ROW LEVEL SECURITY;

--
-- Name: housekeeper_login_attempts; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.housekeeper_login_attempts ENABLE ROW LEVEL SECURITY;

--
-- Name: housekeepers; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.housekeepers ENABLE ROW LEVEL SECURITY;

--
-- Name: housekeeping_days; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.housekeeping_days ENABLE ROW LEVEL SECURITY;

--
-- Name: payment_intents; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.payment_intents ENABLE ROW LEVEL SECURITY;

--
-- Name: properties; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.properties ENABLE ROW LEVEL SECURITY;

--
-- Name: properties properties_public_read; Type: POLICY; Schema: public; Owner: -
--



--
-- Name: push_keys; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.push_keys ENABLE ROW LEVEL SECURITY;

--
-- Name: push_subscriptions; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.push_subscriptions ENABLE ROW LEVEL SECURITY;

--
-- Name: room_ical_feeds; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.room_ical_feeds ENABLE ROW LEVEL SECURITY;

--
-- Name: rooms; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.rooms ENABLE ROW LEVEL SECURITY;

--
-- Name: rooms rooms_public_read; Type: POLICY; Schema: public; Owner: -
--



--
-- Name: sasani_daily; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.sasani_daily ENABLE ROW LEVEL SECURITY;

--
-- Name: staff_activity_log service_role full access on activity; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "service_role full access on activity" ON public.staff_activity_log TO service_role USING (true) WITH CHECK (true);


--
-- Name: agents service_role full access on agents; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "service_role full access on agents" ON public.agents TO service_role USING (true) WITH CHECK (true);


--
-- Name: payment_intents service_role full access on payment_intents; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "service_role full access on payment_intents" ON public.payment_intents TO service_role USING (true) WITH CHECK (true);


--
-- Name: staff service_role full access on staff; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "service_role full access on staff" ON public.staff TO service_role USING (true) WITH CHECK (true);


--
-- Name: staff; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.staff ENABLE ROW LEVEL SECURITY;

--
-- Name: staff staff can read self; Type: POLICY; Schema: public; Owner: -
--

CREATE POLICY "staff can read self" ON public.staff FOR SELECT TO authenticated USING ((auth.uid() = id));


--
-- Name: staff_activity_log; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.staff_activity_log ENABLE ROW LEVEL SECURITY;

--
-- Name: unit_closures; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.unit_closures ENABLE ROW LEVEL SECURITY;

--
-- Name: unit_rates; Type: ROW SECURITY; Schema: public; Owner: -
--

ALTER TABLE public.unit_rates ENABLE ROW LEVEL SECURITY;


-- ─── Row level security on every table ──────────────────────────────────
-- Anything added later must enable RLS too; this block makes the current set
-- airtight in one place.
do $$
declare t record;
begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t.tablename);
    execute format('revoke all on table public.%I from anon, authenticated', t.tablename);
  end loop;
end $$;

revoke all on all sequences in schema public from anon, authenticated;
revoke execute on all functions in schema public from anon, authenticated, public;
grant execute on all functions in schema public to service_role;

-- New tables, sequences and functions start closed as well.
alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke execute on functions from anon, authenticated, public;

-- ─── Storage ────────────────────────────────────────────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types) values
  ('passports',   'passports',   false, 10485760, array['image/jpeg','image/png','image/heic','image/webp']),
  ('receipts',    'receipts',    false, 10485760, array['image/jpeg','image/png','image/heic','image/webp','application/pdf']),
  ('lost-found',  'lost-found',  false, null,     null),
  ('room-photos', 'room-photos', true,  10485760, array['image/jpeg','image/png','image/webp','image/heic'])
on conflict (id) do nothing;

-- Private buckets are reached through the service key and signed URLs only.
create policy "room photos are publicly readable" on storage.objects
  for select using (bucket_id = 'room-photos');
