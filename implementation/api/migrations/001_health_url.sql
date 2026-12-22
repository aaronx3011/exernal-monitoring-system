-- Address that decides whether a service is healthy. Empty: Docker decides.
ALTER TABLE applications ADD COLUMN IF NOT EXISTS health_url varchar(2048);
