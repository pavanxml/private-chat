const displayNameError = 'Enter a display name of 1 to 64 characters on one line.';

function normalizeDisplayName(value) {
  const name = typeof value === 'string' ? value.trim() : '';
  return name && name.length <= 64 && !/[\p{Cc}\u2028-\u202e\u2066-\u2069]/u.test(name) ? name : '';
}

module.exports = { normalizeDisplayName, displayNameError };
