const fs = require('fs');

function buildSdp(streams) {
  const lines = ['v=0', 'o=- 0 0 IN IP4 127.0.0.1', 's=mediasoup-recorder', 't=0 0'];
  for (const s of streams) {
    const { kind, rtpPort, rtcpPort, payloadType, codecName, clockRate, channels, ssrc } = s;
    const ch = channels ? `/${channels}` : '';
    lines.push(`m=${kind} ${rtpPort} RTP/AVP ${payloadType}`);
    lines.push('c=IN IP4 127.0.0.1');
    lines.push(`a=rtcp:${rtcpPort}`);
    lines.push(`a=rtpmap:${payloadType} ${codecName}/${clockRate}${ch}`);
    if (kind === 'video' && codecName.toUpperCase() === 'H264') {
      const pid = s.parameters?.['profile-level-id'] || '42e01f';
      lines.push(`a=fmtp:${payloadType} packetization-mode=1;profile-level-id=${pid}`);
    }
    if (kind === 'video' && (codecName.toUpperCase() === 'VP8' || codecName.toUpperCase() === 'VP9')) {
      lines.push(`a=fmtp:${payloadType} max-fr=30;max-fs=12288`);
    }
    if (kind === 'audio' && codecName.toLowerCase() === 'opus') {
      lines.push(`a=fmtp:${payloadType} useinbandfec=1;usedtx=1`);
    }
    if (ssrc) lines.push(`a=ssrc:${ssrc} cname:mediasoup-recorder`);
    // FFmpeg is the receiver, so it binds the ports to receive RTP from mediasoup.
    lines.push('a=recvonly');
  }
  return lines.join('\r\n') + '\r\n';
}

const sdp = buildSdp([
  {
    kind: 'audio',
    rtpPort: 40104,
    rtcpPort: 46147,
    payloadType: 100,
    codecName: 'opus',
    clockRate: 48000,
    channels: 2,
    ssrc: 123456
  }
]);

fs.writeFileSync('test.sdp', sdp);
console.log(sdp);
