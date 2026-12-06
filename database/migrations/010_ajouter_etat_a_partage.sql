-- see conception to understand state
ALTER TABLE partage ADD COLUMN etat TEXT NOT NULL DEFAULT 'accepte' CHECK (etat IN ('en_attente', 'accepte', 'refuse'));
