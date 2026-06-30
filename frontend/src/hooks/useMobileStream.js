import { useState, useRef, useCallback } from 'react';
import toast from 'react-hot-toast';

export default function useMobileStream(onStreamReceived) {
  const [isCapturing, setIsCapturing] = useState(false);
  const [streamUrl, setStreamUrl] = useState('');
  const imgRef = useRef(null);
  const canvasRef = useRef(null);
  const streamRef = useRef(null);
  const animationRef = useRef(null);

  const startCapture = useCallback(async (url) => {
    try {
      setStreamUrl(url);
      setIsCapturing(true);

      // Create hidden img element for MJPEG stream
      const img = document.createElement('img');
      img.crossOrigin = 'anonymous';
      img.style.display = 'none';
      document.body.appendChild(img);
      imgRef.current = img;

      // Create canvas to capture frames
      const canvas = document.createElement('canvas');
      canvasRef.current = canvas;
      const ctx = canvas.getContext('2d');

      // Start loading MJPEG stream
      img.src = url;
      
      // Wait for first frame
      await new Promise((resolve, reject) => {
        img.onload = resolve;
        img.onerror = () => reject(new Error('Failed to connect to mobile stream'));
        setTimeout(() => reject(new Error('Connection timeout')), 10000);
      });

      // Set canvas size to match stream
      canvas.width = img.naturalWidth || 720;
      canvas.height = img.naturalHeight || 1280;

      console.log(`📱 Mobile stream connected: ${canvas.width}x${canvas.height}`);

      // Capture frames and create MediaStream
      const captureFrame = () => {
        if (!isCapturing) return;
        
        try {
          ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        } catch (e) {
          // Ignore draw errors
        }
        
        animationRef.current = requestAnimationFrame(captureFrame);
      };

      captureFrame();

      // Create MediaStream from canvas
      const stream = canvas.captureStream(30); // 30 FPS
      streamRef.current = stream;

      toast.success('Mobile stream connected!', { icon: '📱' });
      onStreamReceived?.(stream);

    } catch (error) {
      console.error('Error capturing mobile stream:', error);
      toast.error(`Connection failed: ${error.message}`);
      stopCapture();
    }
  }, [isCapturing, onStreamReceived]);

  const stopCapture = useCallback(() => {
    setIsCapturing(false);
    setStreamUrl('');

    if (animationRef.current) {
      cancelAnimationFrame(animationRef.current);
      animationRef.current = null;
    }

    if (streamRef.current) {
      streamRef.current.getTracks().forEach(track => track.stop());
      streamRef.current = null;
    }

    if (imgRef.current) {
      imgRef.current.src = '';
      imgRef.current.remove();
      imgRef.current = null;
    }

    canvasRef.current = null;
  }, []);

  return { isCapturing, streamUrl, startCapture, stopCapture };
}
