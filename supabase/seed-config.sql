-- =============================================================================
-- APEX Speciality Clinic: configuration seed (idempotent; safe to re-run)
--
-- CONFIGURATION ONLY: clinic settings row, the services catalogue and message
-- templates. No patients, leads, appointments, payments, inventory or
-- prescriptions. Re-running never overwrites values the clinic has edited
-- (inserts are ON CONFLICT DO NOTHING).
--
-- Run in the Supabase SQL editor after all migrations.
-- =============================================================================

-- Default clinic settings: Mon-Fri 12:00-21:00, Sat 11:00-21:00, Sun closed,
-- Asia/Kolkata, default consultation fee INR 500. Address/phone/GSTIN are left
-- empty for the clinic to fill in under Settings.
insert into public.clinic_settings (id, name, weekly_hours, default_consultation_fee, timezone, slot_minutes)
values (
  true,
  'APEX Speciality Clinic',
  '{"mon":[["12:00","21:00"]],"tue":[["12:00","21:00"]],"wed":[["12:00","21:00"]],"thu":[["12:00","21:00"]],"fri":[["12:00","21:00"]],"sat":[["11:00","21:00"]],"sun":[]}'::jsonb,
  500,
  'Asia/Kolkata',
  15
)
on conflict (id) do nothing;

-- Services catalogue (15). Prices are left unset (NULL) for the clinic to
-- enter; appointments fall back to the default consultation fee.
insert into public.services (name, category, default_duration_min)
select v.name, v.category::public.service_category, 30
from (values
  ('Acne and Pimple Treatment', 'skin'),
  ('Acne Scar Treatment', 'cosmetic'),
  ('Pigmentation Treatment', 'skin'),
  ('Melasma Treatment', 'skin'),
  ('Hair Fall Consultation', 'hair'),
  ('Dandruff and Scalp Treatment', 'hair'),
  ('Skin Allergy Consultation', 'skin'),
  ('Eczema and Psoriasis Consultation', 'skin'),
  ('Anti-Aging Treatment', 'cosmetic'),
  ('Chemical Peels', 'cosmetic'),
  ('Laser Hair Reduction', 'laser'),
  ('Skin Rejuvenation', 'cosmetic'),
  ('Mole and Wart Consultation', 'skin'),
  ('Cosmetic Dermatology', 'cosmetic'),
  ('General Skin Consultation', 'skin')
) as v(name, category)
where not exists (select 1 from public.services s where lower(s.name) = lower(v.name));

-- WhatsApp message templates. Placeholders: {{patient_name}}, {{appointment_date}},
-- {{appointment_time}}, {{doctor_name}}, {{clinic_name}}, {{clinic_phone}},
-- {{enquiry_ref}}, {{preferred_date}}, {{preferred_time}}, {{reason}},
-- {{rx_no}}, {{invoice_no}}, {{amount}}.
-- wa_template_name stays NULL until a matching template is approved in
-- WhatsApp Manager; wa_variables lists the variables in {{1}}, {{2}}... order.
insert into public.message_templates (key, name, body, wa_variables, language) values
  ('request_received', 'Appointment request received',
   'Hello {{patient_name}}, thank you for contacting {{clinic_name}}. We have received your appointment request (ref {{enquiry_ref}}) for {{preferred_date}}, {{preferred_time}}. Our team will call or message you to confirm a time. This is not yet a confirmed appointment.',
   array['patient_name', 'clinic_name', 'enquiry_ref', 'preferred_date', 'preferred_time'], 'en'),
  ('appointment_confirmed', 'Appointment confirmed',
   'Hello {{patient_name}}, your appointment at {{clinic_name}} is confirmed for {{appointment_date}} at {{appointment_time}} with {{doctor_name}}. Please arrive 10 minutes early. To reschedule, call {{clinic_phone}}.',
   array['patient_name', 'clinic_name', 'appointment_date', 'appointment_time', 'doctor_name', 'clinic_phone'], 'en'),
  ('appointment_rescheduled', 'Appointment rescheduled',
   'Hello {{patient_name}}, your appointment at {{clinic_name}} has been moved to {{appointment_date}} at {{appointment_time}} with {{doctor_name}}. For any questions, call {{clinic_phone}}.',
   array['patient_name', 'clinic_name', 'appointment_date', 'appointment_time', 'doctor_name', 'clinic_phone'], 'en'),
  ('appointment_reminder', 'Appointment reminder (day before)',
   'Reminder: {{patient_name}}, you have an appointment at {{clinic_name}} tomorrow, {{appointment_date}} at {{appointment_time}} with {{doctor_name}}. To reschedule, call {{clinic_phone}}.',
   array['patient_name', 'clinic_name', 'appointment_date', 'appointment_time', 'doctor_name', 'clinic_phone'], 'en'),
  ('appointment_cancelled', 'Appointment cancelled',
   'Hello {{patient_name}}, your appointment at {{clinic_name}} on {{appointment_date}} at {{appointment_time}} has been cancelled. To book a new time, call {{clinic_phone}}.',
   array['patient_name', 'clinic_name', 'appointment_date', 'appointment_time', 'clinic_phone'], 'en'),
  ('prescription_ready', 'Prescription ready',
   'Hello {{patient_name}}, your prescription {{rx_no}} from {{clinic_name}} is ready. Please collect it at the reception or ask us for a copy. For questions, call {{clinic_phone}}.',
   array['patient_name', 'rx_no', 'clinic_name', 'clinic_phone'], 'en'),
  ('payment_receipt', 'Payment receipt',
   'Hello {{patient_name}}, we have received your payment of Rs {{amount}} against invoice {{invoice_no}} at {{clinic_name}}. Thank you.',
   array['patient_name', 'amount', 'invoice_no', 'clinic_name'], 'en')
on conflict (key) do nothing;
