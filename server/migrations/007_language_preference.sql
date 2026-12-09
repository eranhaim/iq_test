-- An explicit language choice on the account (null = follow the browser).
-- users.lang stays as the language seen at sign-up, used for emails when no
-- explicit choice exists. Only the language id is stored: no IP, no location.
ALTER TABLE users
  ADD COLUMN preferred_lang text CHECK (preferred_lang IN ('he', 'en', 'es', 'ru', 'it'));
