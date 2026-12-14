--
-- PostgreSQL database dump
--

\restrict 1MIFqOFrapIXUjHVFi5cmCagHfhmqRmFqSdoNCZl4sfqevCeNIwuOO8OtqpyhJD

-- Dumped from database version 17.11
-- Dumped by pg_dump version 17.10

SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

--
-- Data for Name: users; Type: TABLE DATA; Schema: auth; Owner: -
--

COPY auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, invited_at, confirmation_token, confirmation_sent_at, recovery_token, recovery_sent_at, email_change_token_new, email_change, email_change_sent_at, last_sign_in_at, raw_app_meta_data, raw_user_meta_data, is_super_admin, created_at, updated_at, phone, phone_confirmed_at, phone_change, phone_change_token, phone_change_sent_at, email_change_token_current, email_change_confirm_status, banned_until, reauthentication_token, reauthentication_sent_at, is_sso_user, deleted_at, is_anonymous) FROM stdin;
00000000-0000-0000-0000-000000000000	eadeee4a-4703-4d2a-839c-7fdaedf67442	authenticated	authenticated	balaca007@yahoo.com	$2a$10$m0knafEqTHju9VeNIhBYbetzpfzrR3v7R2bTkUMhRTqNXiIvA0HJa	2026-11-20 07:48:22.655753+00	\N		2026-11-20 07:47:24.27551+00		\N			\N	2026-11-20 07:48:22.662439+00	{"provider": "email", "providers": ["email"]}	{"email_verified": true}	\N	2026-11-20 07:47:24.361728+00	2026-11-20 07:48:22.687218+00	\N	\N			\N		0	\N		\N	f	\N	f
\.


--
-- Data for Name: identities; Type: TABLE DATA; Schema: auth; Owner: -
--

COPY auth.identities (provider_id, user_id, identity_data, provider, last_sign_in_at, created_at, updated_at, id) FROM stdin;
eadeee4a-4703-4d2a-839c-7fdaedf67442	eadeee4a-4703-4d2a-839c-7fdaedf67442	{"sub": "eadeee4a-4703-4d2a-839c-7fdaedf67442", "email": "balaca007@yahoo.com", "email_verified": true, "phone_verified": false}	email	2026-11-20 07:47:24.401784+00	2026-11-20 07:47:24.401873+00	2026-11-20 07:47:24.401873+00	08fc584e-3bd4-4c23-b466-984a821207c1
\.


--
-- PostgreSQL database dump complete
--

\unrestrict 1MIFqOFrapIXUjHVFi5cmCagHfhmqRmFqSdoNCZl4sfqevCeNIwuOO8OtqpyhJD

