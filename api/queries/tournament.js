const SUMMARY_COLUMNS = `
    t.id, t.name, DATE_FORMAT(t.date, '%Y-%m-%d') AS date, t.status, t.revision,
    t.submitted_at, t.review_note, t.event_id,
    t.owner_id, u.username AS owner, t.created_at, t.updated_at`;

module.exports = {
  GET_ALL_TOURNAMENTS: `
    SELECT ${SUMMARY_COLUMNS}
    FROM tournament t LEFT JOIN user u ON u.id = t.owner_id
    ORDER BY t.updated_at DESC, t.id DESC`,
  GET_TOURNAMENTS_BY_OWNER: `
    SELECT ${SUMMARY_COLUMNS}
    FROM tournament t LEFT JOIN user u ON u.id = t.owner_id
    WHERE t.owner_id = ?
    ORDER BY t.updated_at DESC, t.id DESC`,
  GET_TOURNAMENT: `
    SELECT ${SUMMARY_COLUMNS}, t.state
    FROM tournament t LEFT JOIN user u ON u.id = t.owner_id
    WHERE t.id = ?`,
  LOCK_TOURNAMENT: `SELECT id, owner_id, status, revision, state, event_id FROM tournament WHERE id = ? FOR UPDATE`,
  CREATE_TOURNAMENT: `INSERT INTO tournament (owner_id, name, date, state) VALUES (?, ?, ?, ?)`,
  UPDATE_TOURNAMENT: `
    UPDATE tournament SET name = ?, date = ?, status = ?, state = ?, revision = ? WHERE id = ?`,
  COUNT_SUBMITTED: `SELECT COUNT(*) AS count FROM tournament WHERE status = 'submitted'`,
  SUBMIT_TOURNAMENT: `
    UPDATE tournament SET status = 'submitted', submitted_at = CURRENT_TIMESTAMP, review_note = NULL WHERE id = ?`,
  /** Returns a tournament to its organizer. */
  UNLOCK_TOURNAMENT: `
    UPDATE tournament SET status = 'running', submitted_at = NULL, review_note = ?, event_id = NULL WHERE id = ?`,
  PUBLISH_TOURNAMENT: `UPDATE tournament SET status = 'published', event_id = ? WHERE id = ?`,
  DELETE_TOURNAMENT: `DELETE FROM tournament WHERE id = ?`,
  GET_COMMANDS_AFTER: `
    SELECT revision, client_command_id, device_id, command
    FROM tournament_command WHERE tournament_id = ? AND revision > ? ORDER BY revision`,
  GET_COMMANDS_BY_CLIENT_IDS: `
    SELECT client_command_id FROM tournament_command
    WHERE tournament_id = ? AND client_command_id IN (?)`,
  CREATE_COMMANDS: `
    INSERT INTO tournament_command
      (tournament_id, revision, client_command_id, device_id, user_id, command) VALUES ?`,
};
