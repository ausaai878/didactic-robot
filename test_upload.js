const axios = require('axios');
const FormData = require('form-data');
const fs = require('fs');

async function test() {
  const fd = new FormData();
  fs.writeFileSync('test.txt', 'hello world');
  fd.append('file', fs.createReadStream('test.txt'));
  
  try {
    const res = await axios.post('http://31.97.60.80/api/batch-chat/2/upload', fd, {
      headers: {
        ...fd.getHeaders()
      }
    });
    console.log(res.data);
  } catch (err) {
    console.log(err.response?.data || err.message);
  }
}
test();
