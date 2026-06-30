import api from './api';

// Load Cashfree SDK script
export const loadCashfreeScript = () => {
  return new Promise((resolve) => {
    if (window.Cashfree) {
      resolve(true);
      return;
    }
    
    const existing = document.getElementById('cashfree-sdk');
    if (existing) {
      existing.onload = () => resolve(true);
      return;
    }
    
    const script = document.createElement('script');
    script.id = 'cashfree-sdk';
    script.src = 'https://sdk.cashfree.com/js/v3/cashfree.js';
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
      receipt_data: { enrollment_id: enrollmentId }
    });
    return response.data;
  } catch (error) {
    console.error('Error creating payment order:', error);
    throw error;
  }
};

// Initialize Cashfree payment
export const initiatePayment = async (enrollmentId, amount, courseTitle, userDetails, onSuccess, onFailure) => {
  try {
    // Load Cashfree SDK
    const scriptLoaded = await loadCashfreeScript();
    
    if (!scriptLoaded) {
      throw new Error('Failed to load Cashfree SDK');
    }
    
    // Create payment order
    const orderData = await createPaymentOrder(enrollmentId, amount);
    
    // Initialize Cashfree
    const cashfree = new window.Cashfree(orderData.payment_session_id);
    
    // Payment options
    const paymentOptions = {
      paymentSessionId: orderData.payment_session_id,
      redirectTarget: "_modal",
    };
    
    // Open payment modal
    cashfree.redirect(paymentOptions).then((result) => {
      if (result.error) {
        console.error('Payment error:', result.error);
        onFailure(new Error(result.error.message || 'Payment failed'));
        return;
      }
      
      if (result.redirect) {
        console.log('Payment redirecting...');
      }
      
      if (result.paymentDetails) {
        // Verify payment on backend
        const verificationData = {
          order_id: orderData.order_id,
          payment_id: result.paymentDetails.paymentId,
          signature: result.paymentDetails.signature,
          enrollment_id: enrollmentId,
          amount: amount,
        };
        
        api.post('/payments/verify', verificationData)
          .then((response) => {
            if (response.data.success) {
              onSuccess(response.data);
            } else {
              onFailure(new Error('Payment verification failed'));
            }
          })
          .catch((error) => {
            console.error('Verification error:', error);
            onFailure(error);
          });
      }
    }).catch((error) => {
      console.error('Cashfree error:', error);
      onFailure(error);
    });
  } catch (error) {
    onFailure(error);
  }
};
