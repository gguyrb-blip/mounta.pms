-- Company details for tax invoices, edited on Settings > บริษัท instead of in
-- Vercel environment variables. One row (id = 1). Env vars stay as the
-- fallback for any field left empty here.
--
-- Changing these affects only documents issued afterwards: every tax invoice
-- and credit note keeps the seller as it stood when issued (tax_documents.seller).
CREATE TABLE IF NOT EXISTS public.company_settings (
  id          smallint PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  name_th     text CHECK (char_length(name_th) <= 200),
  name_en     text CHECK (char_length(name_en) <= 200),
  address_th  text CHECK (char_length(address_th) <= 500),
  tax_id      text CHECK (tax_id IS NULL OR tax_id = '' OR tax_id ~ '^\d{13}$'),
  branch      text CHECK (char_length(branch) <= 60),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  updated_by  text
);

ALTER TABLE public.company_settings ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.company_settings FROM anon, authenticated;
GRANT ALL ON public.company_settings TO service_role;
