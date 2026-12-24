-- Tax invoices (ใบกำกับภาษี) and credit notes (ใบลดหนี้).
--
-- Only for a hotel company that is VAT-registered: the app refuses to issue
-- anything until COMPANY_TAX_ID is set (see lib/tax-invoice.ts).
--
-- What the Revenue Code asks of these documents, and how this table answers:
--   * Numbers run in sequence with no gaps or repeats (มาตรา 86/4).
--     A number is taken and the document written in ONE function call, inside
--     one transaction. If the insert fails, the number is rolled back with it,
--     so a failed issue never leaves a hole in the sequence.
--   * An issued document is never edited or deleted. A trigger refuses both.
--     A mistake is corrected with a credit note that points at the invoice
--     (มาตรา 86/10), and a fresh invoice if needed.
--   * The seller's name, address, tax ID and branch are copied onto the row
--     when it is issued, so a later change of address does not rewrite
--     documents already handed to guests.

CREATE TABLE public.tax_documents (
    id uuid DEFAULT gen_random_uuid() PRIMARY KEY,
    kind text NOT NULL CHECK (kind IN ('invoice', 'credit_note')),
    doc_no text NOT NULL UNIQUE,
    series_year integer NOT NULL,
    seq integer NOT NULL,
    issue_date date NOT NULL DEFAULT ((now() AT TIME ZONE 'Asia/Bangkok'))::date,
    issued_at timestamp with time zone NOT NULL DEFAULT now(),
    property_id uuid REFERENCES public.properties(id) ON DELETE RESTRICT,
    booking_id uuid REFERENCES public.bookings(id) ON DELETE RESTRICT,
    booking_ref text,
    -- seller, as it stood when issued
    seller jsonb NOT NULL,
    -- buyer
    buyer_name text NOT NULL CHECK (length(btrim(buyer_name)) > 0),
    buyer_address text,
    buyer_tax_id text CHECK (buyer_tax_id IS NULL OR buyer_tax_id ~ '^[0-9]{13}$'),
    buyer_branch text,
    -- [{ "description": text, "qty": number, "unit_price": number, "amount": number }]
    lines jsonb NOT NULL CHECK (jsonb_typeof(lines) = 'array' AND jsonb_array_length(lines) > 0),
    prices_include_vat boolean NOT NULL DEFAULT true,
    vat_rate numeric(5,2) NOT NULL DEFAULT 7 CHECK (vat_rate >= 0),
    subtotal numeric(12,2) NOT NULL,          -- value before VAT
    vat_amount numeric(12,2) NOT NULL,
    total numeric(12,2) NOT NULL,             -- value including VAT
    -- credit notes only
    ref_doc_id uuid REFERENCES public.tax_documents(id) ON DELETE RESTRICT,
    reason text,
    issued_by text,
    created_at timestamp with time zone NOT NULL DEFAULT now(),
    UNIQUE (kind, series_year, seq),
    CHECK (abs(subtotal + vat_amount - total) < 0.005),
    CHECK ((kind = 'invoice' AND ref_doc_id IS NULL AND total > 0)
        OR (kind = 'credit_note' AND ref_doc_id IS NOT NULL AND total > 0 AND reason IS NOT NULL AND length(btrim(reason)) > 0))
);

CREATE INDEX tax_documents_issue_date_idx ON public.tax_documents (issue_date);
CREATE INDEX tax_documents_booking_idx ON public.tax_documents (booking_id);
CREATE INDEX tax_documents_ref_doc_idx ON public.tax_documents (ref_doc_id);

CREATE TABLE public.tax_document_counters (
    kind text NOT NULL,
    series_year integer NOT NULL,
    last_seq integer NOT NULL DEFAULT 0,
    PRIMARY KEY (kind, series_year)
);

-- Issued documents are final.
CREATE FUNCTION public.tax_documents_are_final() RETURNS trigger
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
BEGIN
  RAISE EXCEPTION 'Tax documents cannot be changed or deleted once issued. Issue a credit note instead.';
END;
$$;

CREATE TRIGGER tax_documents_no_update BEFORE UPDATE OR DELETE ON public.tax_documents
  FOR EACH ROW EXECUTE FUNCTION public.tax_documents_are_final();

-- Take the next number and write the document in the same transaction.
-- Numbers restart each Buddhist year: TI2569-00001, CN2569-00001.
CREATE FUNCTION public.issue_tax_document(p_doc jsonb) RETURNS public.tax_documents
    LANGUAGE plpgsql
    SET search_path TO 'public'
    AS $$
DECLARE
  v_kind text := p_doc->>'kind';
  v_date date := COALESCE((p_doc->>'issue_date')::date, ((now() AT TIME ZONE 'Asia/Bangkok'))::date);
  v_year integer := EXTRACT(year FROM v_date)::integer + 543;
  v_seq integer;
  v_row public.tax_documents;
  v_ref public.tax_documents;
  v_credited numeric;
BEGIN
  IF v_kind NOT IN ('invoice', 'credit_note') THEN
    RAISE EXCEPTION 'Unknown document kind %', v_kind;
  END IF;

  IF v_kind = 'credit_note' THEN
    SELECT * INTO v_ref FROM tax_documents WHERE id = (p_doc->>'ref_doc_id')::uuid FOR UPDATE;
    IF v_ref.id IS NULL OR v_ref.kind <> 'invoice' THEN
      RAISE EXCEPTION 'A credit note must point at a tax invoice';
    END IF;
    SELECT COALESCE(sum(total), 0) INTO v_credited FROM tax_documents WHERE ref_doc_id = v_ref.id;
    IF v_credited + (p_doc->>'total')::numeric > v_ref.total + 0.005 THEN
      RAISE EXCEPTION 'Credit notes would exceed the invoice total (% already credited of %)', v_credited, v_ref.total;
    END IF;
  END IF;

  INSERT INTO tax_document_counters (kind, series_year, last_seq) VALUES (v_kind, v_year, 1)
  ON CONFLICT (kind, series_year) DO UPDATE SET last_seq = tax_document_counters.last_seq + 1
  RETURNING last_seq INTO v_seq;

  INSERT INTO tax_documents (
    kind, doc_no, series_year, seq, issue_date, property_id, booking_id, booking_ref, seller,
    buyer_name, buyer_address, buyer_tax_id, buyer_branch, lines, prices_include_vat, vat_rate,
    subtotal, vat_amount, total, ref_doc_id, reason, issued_by
  ) VALUES (
    v_kind,
    (CASE v_kind WHEN 'invoice' THEN 'TI' ELSE 'CN' END) || v_year || '-' || lpad(v_seq::text, 5, '0'),
    v_year, v_seq, v_date,
    NULLIF(p_doc->>'property_id', '')::uuid,
    NULLIF(p_doc->>'booking_id', '')::uuid,
    NULLIF(p_doc->>'booking_ref', ''),
    p_doc->'seller',
    p_doc->>'buyer_name',
    NULLIF(p_doc->>'buyer_address', ''),
    NULLIF(p_doc->>'buyer_tax_id', ''),
    NULLIF(p_doc->>'buyer_branch', ''),
    p_doc->'lines',
    COALESCE((p_doc->>'prices_include_vat')::boolean, true),
    COALESCE((p_doc->>'vat_rate')::numeric, 7),
    (p_doc->>'subtotal')::numeric,
    (p_doc->>'vat_amount')::numeric,
    (p_doc->>'total')::numeric,
    NULLIF(p_doc->>'ref_doc_id', '')::uuid,
    NULLIF(p_doc->>'reason', ''),
    NULLIF(p_doc->>'issued_by', '')
  ) RETURNING * INTO v_row;

  RETURN v_row;
END;
$$;

-- Same rules as every other table (see the base migration): only the server,
-- with the service-role key, reads or writes these.
ALTER TABLE public.tax_documents ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.tax_document_counters ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.tax_documents, public.tax_document_counters FROM anon, authenticated;
REVOKE ALL ON FUNCTION public.issue_tax_document(jsonb) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.tax_documents_are_final() FROM PUBLIC, anon, authenticated;
GRANT ALL ON public.tax_documents, public.tax_document_counters TO service_role;
GRANT EXECUTE ON FUNCTION public.issue_tax_document(jsonb) TO service_role;
