-- 045 — Add the male_dorm room type (2026-07)
-- Run in: Supabase Dashboard → SQL Editor
--
-- Thungsao has a male dormitory sold per bed, but room_type only had
-- mixed_dorm / female_dorm / private_twin / private_queen, so it had to be
-- mislabelled as "Dorm รวม". Adding the value is additive — existing rows and
-- the other values are untouched.
ALTER TYPE room_type ADD VALUE IF NOT EXISTS 'male_dorm';
