const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const CHAT_DIR = path.join(__dirname, '../../chat_data');
const ENCRYPTION_KEY = process.env.JWT_SECRET || 'queenaxe-default-chat-secret-key-2024';
const ALGORITHM = 'aes-256-cbc';
const IV_LENGTH = 16;

// Ensure chat directory exists
if (!fs.existsSync(CHAT_DIR)) {
  fs.mkdirSync(CHAT_DIR, { recursive: true });
}

function encrypt(text) {
  const iv = crypto.randomBytes(IV_LENGTH);
  const key = crypto.scryptSync(ENCRYPTION_KEY, 'queenaxe-salt', 32);
  const cipher = crypto.createCipheriv(ALGORITHM, key, iv);
  let encrypted = cipher.update(text, 'utf8', 'hex');
  encrypted += cipher.final('hex');
  return iv.toString('hex') + ':' + encrypted;
}

function decrypt(text) {
  try {
    const [ivHex, encryptedHex] = text.split(':');
    if (!ivHex || !encryptedHex) return text; // Not in encrypted format

    const iv = Buffer.from(ivHex, 'hex');
    const key = crypto.scryptSync(ENCRYPTION_KEY, 'queenaxe-salt', 32);
    const decipher = crypto.createDecipheriv(ALGORITHM, key, iv);
    let decrypted = decipher.update(encryptedHex, 'hex', 'utf8');
    decrypted += decipher.final('utf8');
    return decrypted;
  } catch (err) {
    console.error('[CHAT_STORAGE] Decryption failed:', err.message);
    return text; // Fallback to raw text
  }
}

function getChatFilePath(batchId, type) {
  const suffix = type === 'internal' ? '_internal' : '';
  return path.join(CHAT_DIR, `batch_${batchId}${suffix}.json`);
}

function getBatchChat(batchId, type) {
  const filePath = getChatFilePath(batchId, type);
  if (!fs.existsSync(filePath)) {
    return [];
  }
  try {
    const rawData = fs.readFileSync(filePath, 'utf8').trim();
    if (!rawData) return [];

    let jsonData;
    if (rawData.startsWith('[') || rawData.startsWith('{')) {
      // Legacy unencrypted data
      jsonData = rawData;
    } else {
      jsonData = decrypt(rawData);
    }
    
    return JSON.parse(jsonData);
  } catch (error) {
    console.error('Error reading chat file:', error);
    return [];
  }
}

function saveBatchChat(batchId, messages, type) {
  const filePath = getChatFilePath(batchId, type);
  try {
    const jsonData = JSON.stringify(messages);
    const encryptedData = encrypt(jsonData);
    fs.writeFileSync(filePath, encryptedData, 'utf8');
    return true;
  } catch (error) {
    if (error.code === 'EACCES' || error.code === 'EPERM') {
      try {
        if (fs.existsSync(filePath)) fs.chmodSync(filePath, 0o666);
        fs.chmodSync(CHAT_DIR, 0o777);
        const jsonData = JSON.stringify(messages);
        const encryptedData = encrypt(jsonData);
        fs.writeFileSync(filePath, encryptedData, 'utf8');
        return true;
      } catch (retryErr) {
        console.error('Error saving chat file after chmod retry:', retryErr.message);
      }
    }
    console.error('Error saving chat file:', error);
    return false;
  }
}

function addMessage(batchId, message, type) {
  const messages = getBatchChat(batchId, type);
  const newMessage = {
    id: message.id || `${Date.now()}_${Math.random().toString(36).substr(2, 6)}`,
    created_at: message.created_at || new Date().toISOString(),
    ...message
  };
  // Avoid duplicate ID insertions
  if (!messages.some(m => String(m.id) === String(newMessage.id))) {
    messages.push(newMessage);
    saveBatchChat(batchId, messages, type);
  }
  return newMessage;
}

function editMessage(batchId, messageId, newText, mentions = [], type = null) {
  const messages = getBatchChat(batchId, type);
  const msg = messages.find(m => String(m.id) === String(messageId));
  if (msg) {
    msg.message = newText;
    msg.is_edited = true;
    msg.edited_at = new Date().toISOString();
    if (Array.isArray(mentions)) {
      msg.mentions = mentions;
    }
    saveBatchChat(batchId, messages, type);
    return msg;
  }
  return null;
}

function getMessagesWithinRetention(batchId, type = null, days = 16) {
  const messages = getBatchChat(batchId, type);
  const cutoffTime = Date.now() - (days * 24 * 60 * 60 * 1000);
  return messages.filter(m => {
    const ts = new Date(m.created_at).getTime();
    return isNaN(ts) || ts >= cutoffTime;
  });
}

function deleteMessage(batchId, messageId, type) {
  const messages = getBatchChat(batchId, type);
  const index = messages.findIndex(m => String(m.id) === String(messageId));
  if (index !== -1) {
    messages.splice(index, 1);
    saveBatchChat(batchId, messages, type);
    return true;
  }
  return false;
}

function getStats(batchId, type) {
  const messages = getMessagesWithinRetention(batchId, type, 16);
  const totalMessages = messages.length;
  const activeUsers = [...new Set(messages.map(m => m.user_id))].length;
  const lastMessageAt = messages.length > 0 ? messages[messages.length - 1].created_at : null;
  return { totalMessages, activeUsers, lastMessageAt };
}

module.exports = {
  getChatFilePath,
  getBatchChat,
  getMessagesWithinRetention,
  saveBatchChat,
  addMessage,
  editMessage,
  deleteMessage,
  getStats
};
