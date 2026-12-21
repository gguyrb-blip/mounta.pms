-- 078 · The cars a guest brings
--
-- Hat Yai gives every stay one reserved space and sells the rest at ฿300 a car
-- a night, so the check-in form now asks for a registration number per car —
-- the free one included. Those numbers had nowhere to go but internal_notes,
-- which is a paragraph: it cannot be counted, cannot be a tag on the booking,
-- and cannot answer "whose car is in bay 2" without somebody reading prose.
--
-- An array rather than its own table. A plate is a fact about THIS stay, not an
-- entity with a life of its own — the same guest may bring a different car next
-- time, and a vehicles table would invite us to pretend otherwise. The count is
-- array_length, so "how many cars" needs nothing stored separately and cannot
-- disagree with the list.
--
-- The FIRST element is the car in the included space; the rest are the ones
-- that were charged for. That ordering is the only thing linking a plate to a
-- bay, so the form submits them in that order and nothing should re-sort them.
--
-- What is NOT here: the money. The extra-parking charge belongs on the folio
-- like every other extra (reserved_parking already exists as a folio type), not
-- in a second column that could drift from what was actually collected.
--
-- Safe to re-run.

ALTER TABLE bookings ADD COLUMN IF NOT EXISTS vehicle_plates TEXT[];

COMMENT ON COLUMN bookings.vehicle_plates IS
  'Registration numbers for the cars on this stay, in bay order: the first is the included space, the rest were charged. NULL or empty = arriving without a car.';

-- Answers "which booking owns this plate" from the gate, where somebody is
-- standing next to a car they cannot place. GIN because the lookup is
-- membership in the array, not a prefix of a column.
CREATE INDEX IF NOT EXISTS bookings_vehicle_plates_idx ON bookings USING GIN (vehicle_plates);
