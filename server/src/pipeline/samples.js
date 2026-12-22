// Pre-recorded "speech" for mock mode: the rest of the system can be tested with no GPU and no internet.
export const SAMPLES = [
  { id: 'ur-invoice', language: 'ur', transcript: 'احمد صاحب کو سلائی مشین کا بارہ ہزار روپے کا بل بھیج دو', english: 'Send an invoice of Rs. 12,000 to Mr. Ahmed for the sewing machine he bought.' },
  { id: 'ur-payment', language: 'ur', transcript: 'احمد نے آج دو ہزار روپے دیے ہیں', english: 'Mr. Ahmed has paid Rs. 2,000 today.' },
  { id: 'ur-stock', language: 'ur', transcript: 'چائے کے پچاس پیکٹ چار سو روپے والے ڈال دو', english: 'Add 50 packets of tea at Rs. 400 each.' },
  { id: 'ur-customer', language: 'ur', transcript: 'نیا گاہک ثنا، فون نمبر 0300-1234567 شامل کرو', english: 'Add a new customer, Sana, phone number 0300-1234567.' },
  { id: 'ur-query', language: 'ur', transcript: 'آج میں نے کتنا بیچا؟ کس کے پیسے باقی ہیں؟', english: 'How much did I sell today? Who still owes me money?' },
  { id: 'pa-invoice', language: 'pa', transcript: 'احمد صاحب نوں سلائی مشین دا باراں ہزار دا بل گھل دیو', english: 'Send an invoice of Rs. 12,000 to Mr. Ahmed for the sewing machine he bought.' },
  { id: 'ur-reminder', language: 'ur', transcript: 'بلال کو باقی پیسوں کی یاد دہانی کراؤ', english: 'Remind Mr. Bilal about his pending payment.' },
  { id: 'ur-weather', language: 'ur', transcript: 'کل موسم کیسا ہوگا؟', english: 'What will the weather be like tomorrow?' },
];
export const findSample = (id) => SAMPLES.find((s) => s.id === id);
