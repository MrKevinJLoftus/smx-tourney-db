/** A command the rules don't allow. `code` is stable; `message` is for people. */
class EngineError extends Error {
  constructor(code, message, details = {}) {
    super(message);
    this.name = 'EngineError';
    this.code = code;
    this.details = details;
  }
}

function fail(code, message, details) {
  throw new EngineError(code, message, details);
}

module.exports = { EngineError, fail };
