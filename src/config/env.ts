import dotenv from 'dotenv';
dotenv.config();

function required(key: string): string {
  const val = process.env[key];
  if (!val) throw new Error(`Variável de ambiente obrigatória ausente: ${key}`);
  return val;
}

export const env = {
  port: parseInt(process.env.PORT || '3000'),
  nodeEnv: process.env.NODE_ENV || 'development',
  isDev: process.env.NODE_ENV !== 'production',

  db: {
    host: process.env.DB_HOST || 'localhost',
    port: parseInt(process.env.DB_PORT || '5432'),
    name: process.env.DB_NAME || 'regis_db',
    user: process.env.DB_USER || 'regis_user',
    password: required('DB_PASSWORD'),
    ssl: process.env.DB_SSL === 'true',
  },

  jwt: {
    secret: required('JWT_SECRET'),
    expiresIn: process.env.JWT_EXPIRES_IN || '7d',
  },

  openai: {
    apiKey: required('OPENAI_API_KEY'),
  },

  meta: {
    phoneId: process.env.META_PHONE_ID || '923609040844949',
    accessToken: required('META_ACCESS_TOKEN'),
    verifyToken: required('META_VERIFY_TOKEN'),
    apiVersion: process.env.META_API_VERSION || 'v24.0',
  },

  ticto: {
    webhookSecret: process.env.TICTO_WEBHOOK_SECRET || '',
  },

  resend: {
    apiKey: process.env.RESEND_API_KEY || '',
    from: process.env.EMAIL_FROM || 'noreply@falaregis.com',
  },

  aws: {
    region: process.env.AWS_REGION || 'us-east-1',
    accessKeyId: process.env.AWS_ACCESS_KEY_ID || '',
    secretAccessKey: process.env.AWS_SECRET_ACCESS_KEY || '',
    s3Bucket: process.env.S3_BUCKET || 'regis-media',
  },

  admin: {
    email: process.env.ADMIN_EMAIL || '',
    // Números separados por vírgula: "5531999990001,5531999990002"
    whatsapp: process.env.ADMIN_WHATSAPP || '',
    alertLevel: (process.env.ALERT_MIN_LEVEL || 'error') as 'error' | 'warn' | 'info',
  },

  google: {
    clientId: process.env.GOOGLE_CLIENT_ID || '',
    clientSecret: process.env.GOOGLE_CLIENT_SECRET || '',
    redirectUri: process.env.GOOGLE_REDIRECT_URI || 'http://localhost:3000/api/calendar/callback',
  },

  app: {
    dashboardUrl: process.env.APP_DASHBOARD_URL || 'http://localhost:5173',
  },
};
