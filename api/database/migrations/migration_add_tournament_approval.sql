-- Tournament runner: submitting results for approval, and the event an approval published.
-- `status` is now one of draft, running, submitted or published.

ALTER TABLE `tournament`
  ADD COLUMN `submitted_at` TIMESTAMP NULL DEFAULT NULL AFTER `revision`,
  ADD COLUMN `review_note` VARCHAR(500) NULL DEFAULT NULL AFTER `submitted_at`,
  ADD COLUMN `event_id` INT NULL DEFAULT NULL AFTER `review_note`,
  ADD KEY `idx_tournament_status` (`status`),
  ADD CONSTRAINT `fk_tournament_event` FOREIGN KEY (`event_id`) REFERENCES `event`(`id`) ON DELETE SET NULL ON UPDATE CASCADE;
