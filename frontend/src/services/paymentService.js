import api from './api';

// Load Razorpay script
export const loadRazorpayScript = () => {
  return new Promise((resolve) => {
    const script = document.createElement('script');
    script.src = 'https://checkout.razorpay.com/v1/checkout.js';
    script.onload = () => resolve(true);
    script.onerror = () => resolve(false);
    document.body.appendChild(script);
  });
};

// Create payment order
export const createPaymentOrder = async (enrollmentId, amount) => {
  try {
    const response = await api.post('/payments/create-order', {
      enrollment_id: enrollmentId,
      amount: amount,
      currency: 'INR',
    });
    return response.data;
  } catch (error) {
    console.error('Create order error:', error);
    throw error;
  }
};

// Verify payment
export const verifyPayment = async (paymentData) => {
  try {
    const response = await api.post('/payments/verify', paymentData);
    return response.data;
  } catch (error) {
    console.error('Verify payment error:', error);
    throw error;
  }
};

// Initialize Razorpay payment
export const initiatePayment = async (enrollmentId, amount, courseTitle, userDetails, onSuccess, onFailure) => {
  try {
    // Load Razorpay script
    const scriptLoaded = await loadRazorpayScript();
    
    if (!scriptLoaded) {
      throw new Error('Failed to load Razorpay SDK');
    }
    
    // Create order
    const orderData = await createPaymentOrder(enrollmentId, amount);
    
    // Razorpay options
    const options = {
      key: orderData.key_id,
      amount: orderData.amount,
      currency: orderData.currency,
      order_id: orderData.order_id,
      name: 'QueenAxe Language LMS',
      description: `Payment for ${courseTitle}`,
      prefill: {
        name: userDetails.name,
        email: userDetails.email,
        contact: userDetails.phone || '',
      },
      notes: {
        enrollment_id: enrollmentId,
        course: courseTitle
      },
      theme: {
        color: '#4caf50',
      },
      config: {
        display: {
          blocks: {
            banks: {
              name: 'All payment methods',
              instruments: [
                {
                  method: 'upi'
                },
                {
                  method: 'netbanking'
                },
                {
                  method: 'wallet'
                },
                {
                  method: 'card'
                }
              ]
            }
          },
          sequence: ['block.banks'],
          preferences: {
            show_default_blocks: true
          }
        }
      },
      handler: async function (response) {
        try {
          // Verify payment on backend
          const verificationData = {
            razorpay_order_id: response.razorpay_order_id,
            razorpay_payment_id: response.razorpay_payment_id,
            razorpay_signature: response.razorpay_signature,
            enrollment_id: enrollmentId,
            amount: orderData.amount,
          };
          
          const result = await verifyPayment(verificationData);
          
          if (result.success) {
            onSuccess(result);
          } else {
            onFailure(new Error('Payment verification failed'));
          }
        } catch (error) {
          onFailure(error);
        }
      },
      modal: {
        ondismiss: function () {
          onFailure(new Error('Payment cancelled by user'));
        },
        escape: true,
        backdropclose: false
      },
    };
    
    // Open Razorpay checkout
    const razorpay = new window.Razorpay(options);
    
    razorpay.on('payment.failed', function (response) {
      console.error('Payment failed:', response.error);
      const errorMsg = response.error.description || 'Payment failed. Please try again.';
      onFailure(new Error(errorMsg));
    });
    
    razorpay.open();
  } catch (error) {
    onFailure(error);
  }
};
