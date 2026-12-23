-- Tournament runner: live tournaments and their command log, kept apart from published results.
-- `state` is the tourney-engine state. It is LONGTEXT rather than JSON so MySQL stores it exactly as
-- written, and a device's copy can be compared with the server's.

CREATE TABLE IF NOT EXISTS `tournament` (
    `id` INT AUTO_INCREMENT PRIMARY KEY,
    `owner_id` INT NULL,
    `name` VARCHAR(100) NOT NULL,
    `date` DATE NULL,
    `status` VARCHAR(20) NOT NULL DEFAULT 'draft',
    `state` LONGTEXT NOT NULL,
    `revision` INT UNSIGNED NOT NULL DEFAULT 0,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    `updated_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    KEY `idx_tournament_owner_id` (`owner_id`),
    FOREIGN KEY (`owner_id`) REFERENCES `user`(`id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- Every accepted change, in order. `client_command_id` is made up by the device that sent it, so a
-- device that never heard back can send the same change again without it being applied twice.
CREATE TABLE IF NOT EXISTS `tournament_command` (
    `id` INT AUTO_INCREMENT PRIMARY KEY,
    `tournament_id` INT NOT NULL,
    `revision` INT UNSIGNED NOT NULL,
    `client_command_id` VARCHAR(64) NOT NULL,
    `device_id` VARCHAR(64) NOT NULL,
    `user_id` INT NULL,
    `command` LONGTEXT NOT NULL,
    `created_at` TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
    UNIQUE KEY `uniq_tournament_command_revision` (`tournament_id`, `revision`),
    UNIQUE KEY `uniq_tournament_command_client_id` (`tournament_id`, `client_command_id`),
    FOREIGN KEY (`tournament_id`) REFERENCES `tournament`(`id`) ON DELETE CASCADE ON UPDATE CASCADE,
    FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON DELETE SET NULL ON UPDATE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

-- StatManiaX and smx.573.no use the same account id. Linked once, reused at every event.
ALTER TABLE `player`
  ADD COLUMN `smx_account_id` INT UNSIGNED NULL DEFAULT NULL AFTER `pronouns`,
  ADD UNIQUE KEY `uniq_player_smx_account_id` (`smx_account_id`);
