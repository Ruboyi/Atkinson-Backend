-- Apply to the selected application schema before starting the updated backend.
-- Existing verificationCode values remain available for account activation.
ALTER TABLE users
    ADD COLUMN passwordResetTokenHash CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
    ADD COLUMN passwordResetExpiresAt DATETIME NULL COMMENT 'UTC',
    ADD UNIQUE INDEX users_password_reset_token_hash_uq (passwordResetTokenHash);
