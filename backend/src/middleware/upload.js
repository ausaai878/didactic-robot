const multer = require('multer');
const path = require('path');
const fs = require('fs');

// Ensure uploads directory exists
const uploadDir = './uploads';
if (!fs.existsSync(uploadDir)) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

// Configure storage
const storage = multer.diskStorage({
  destination: function (req, file, cb) {
    cb(null, uploadDir);
  },
  filename: function (req, file, cb) {
    const uniqueSuffix = Date.now() + '-' + Math.round(Math.random() * 1E9);
    cb(null, uniqueSuffix + path.extname(file.originalname));
  }
});

// File filter for media/document uploads (study materials, H5P, etc.)
//
// CRITICAL FIX: Be lenient with mimetypes. Browsers often send application/octet-stream
// for drag-and-drop or when the mimetype can't be determined. We accept any file as
// long as the extension looks reasonable, OR the mimetype looks like media.
const fileFilter = (req, file, cb) => {
  const allowedExts = /jpeg|jpg|png|gif|webp|svg|bmp|pdf|doc|docx|txt|zip|mp3|mp4|avi|webm|mkv|mov|m4a|wav|ogg|xls|xlsx|ppt|pptx|rtf|csv|json/;
  const extname = allowedExts.test(path.extname(file.originalname).toLowerCase());

  // If extension is allowed, accept regardless of mimetype
  if (extname) return cb(null, true);

  // Otherwise check mimetype (browsers can send a generic type)
  const allowedMime = /jpeg|jpg|png|gif|webp|svg|bmp|pdf|doc|docx|txt|zip|mp3|mp4|avi|webm|mkv|mov|m4a|wav|ogg|xls|xlsx|ppt|pptx|rtf|csv|json/;
  const mimetype = allowedMime.test(file.mimetype) || file.mimetype.includes('image/') ||
                   file.mimetype.includes('video/') || file.mimetype.includes('audio/') ||
                   file.mimetype === 'application/octet-stream';

  if (mimetype) return cb(null, true);

  cb(new Error('Invalid file type. Only images, documents, and media files are allowed.'));
};

// Standard upload — used for study materials, H5P, etc.
const upload = multer({
  storage: storage,
  limits: {
    fileSize: 2 * 1024 * 1024 * 1024, // 2GB max — Jibri recordings can be large
  },
  fileFilter: fileFilter,
});

// Assignment upload — accepts any file type (students submit code, text, PDFs, etc.)
// Only restricts size to 50MB to prevent abuse.
upload.assignment = multer({
  storage: storage,
  limits: {
    fileSize: 50 * 1024 * 1024, // 50MB max for assignment submissions
  },
  // No fileFilter — accept any file type
});

// Chat upload — 50MB max for chat messages
upload.chat = multer({
  storage: storage,
  limits: {
    fileSize: 50 * 1024 * 1024, // 50MB max for chat images/files
  },
  fileFilter: fileFilter,
});

module.exports = upload;
