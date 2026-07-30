/**
 * mediasoup v3 configuration.
 * All values are read from environment variables with safe defaults.
 * MEDIASOUP_ANNOUNCED_IP is REQUIRED — validated on boot in mediasoupService.js.
 */

const os = require('os');

const mediaCodecs = [
  // Opus audio — first for priority; continuous transmission (usedtx: 0) prevents voice cutoff/clipping
  {
    kind: 'audio',
    mimeType: 'audio/opus',
    clockRate: 48000,
    channels: 2,
    parameters: {
      useinbandfec: 1, // inband forward error correction
      usedtx: 0,       // CRITICAL: Disable DTX (silence suppression) to prevent audio cutoff
    },
  },
  // VP8 — PRIMARY video codec (software libvpx provides robust encoding on all devices)
  {
    kind: 'video',
    mimeType: 'video/VP8',
    clockRate: 90000,
    parameters: {
      'x-google-start-bitrate': 1000,
    },
  },
  // H.264 — fallback video codec
  {
    kind: 'video',
    mimeType: 'video/H264',
    clockRate: 90000,
    parameters: {
      'packetization-mode': 1,
      'profile-level-id': '42e01f',
      'level-asymmetry-allowed': 1,
      'x-google-start-bitrate': 1000,
    },
  },
];

const workerCount =
  Number(process.env.MEDIASOUP_WORKERS) ||
  os.availableParallelism?.() ||
  os.cpus().length;

module.exports = {
  worker: {
    rtcMinPort: Number(process.env.MEDIASOUP_MIN_PORT) || 40000,
    rtcMaxPort: Number(process.env.MEDIASOUP_MAX_PORT) || 49999,
    logLevel: process.env.NODE_ENV === 'development' ? 'debug' : 'warn',
    logTags: ['info', 'ice', 'dtls', 'rtp', 'srtp', 'rtcp', 'bwe', 'simulcast'],
    count: workerCount,
  },

  router: {
    mediaCodecs,
  },

  webRtcTransport: {
    listenIps: [
      {
        ip: process.env.MEDIASOUP_LISTEN_IP || '0.0.0.0',
        announcedIp: process.env.MEDIASOUP_ANNOUNCED_IP, // validated on startup
      },
    ],
    enableUdp: true,
    enableTcp: true,
    preferUdp: true,
    initialAvailableOutgoingBitrate: 1_500_000,  // Higher initial bitrate
    minimumAvailableOutgoingBitrate: 200_000,  // Higher minimum
    maxSctpMessageSize: 262144,
    maxIncomingBitrate: Number(process.env.MEDIASOUP_MAX_INCOMING_BITRATE) || 3_000_000,  // Higher limit
    // Enable REMB, Transport-CC for better bandwidth estimation
    enableSctp: true,
    numSctpStreams: { OS: 1024, MIS: 1024 },
  },

  // For recorder — loopback only; FFmpeg runs in same container.
  // comedia=false: mediasoup is the SENDER and we explicitly tell it where
  // to send RTP (to ffmpeg's bound port from the SDP). This is the correct
  // mode for our architecture where ffmpeg is the receiver.
  // rtcpMux=false gives FFmpeg separate RTCP port as required by SDP input.
  plainTransport: {
    listenIp: { ip: '127.0.0.1', announcedIp: null },
    rtcpMux: false,
    comedia: false,
  },

  // AudioLevelObserver per router — drives active-speaker detection
  audioLevelObserver: {
    maxEntries: Number(process.env.MEETING_ACTIVE_SPEAKER_COUNT) || 6,
    threshold: -50,   // dBov (less sensitive, only detect actual speech)
    interval: 500,    // ms (faster detection - 500ms vs 800ms)
  },

  // TURN server config passed to clients
  turn: {
    enabled: process.env.TURN_ENABLED !== 'false',
    urls: process.env.TURN_URL ? [process.env.TURN_URL] : [],
    username: process.env.TURN_USERNAME || '',
    credential: process.env.TURN_CREDENTIAL || '',
  },
};
