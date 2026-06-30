/**
 * Helper to mask email for privacy
 * Admin sees full email.
 * Others see masked version: j***@example.com
 */
const maskEmail = (email, role) => {
  if (role === 'admin') return email;
  if (!email) return '';
  const [user, domain] = email.split('@');
  if (!domain) return email;
  // Handle very short usernames
  if (user.length <= 1) return `${user}@${domain}`;
  return `${user[0]}${new Array(user.length).join('*')}@${domain}`;
};

/**
 * Helper to mask phone for privacy
 */
const maskPhone = (phone, role) => {
  if (role === 'admin') return phone;
  if (!phone) return '';
  const cleanPhone = phone.trim();
  if (cleanPhone.length <= 4) return cleanPhone;
  return `${cleanPhone.slice(0, 2)}${new Array(cleanPhone.length - 4).join('*')}${cleanPhone.slice(-2)}`;
};

module.exports = {
  maskEmail,
  maskPhone
};
