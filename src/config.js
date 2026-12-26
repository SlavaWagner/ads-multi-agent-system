import fs from 'fs';
import path from 'path';
import axios from 'axios';
import { fileURLToPath } from 'url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
export const PROJECT_ROOT = path.resolve(__dirname, '..');

export function resolveConfigPath() {
  const override =
    process.env.ADS_MAS_CONFIG ||
    process.env.ADS_KIT_CONFIG ||
    process.env.SWA_GOOGLE_ADS_CONFIG;
  return override ? path.resolve(override) : path.resolve(PROJECT_ROOT, 'config.json');
}

export function resolveStorageDir() {
  const override = process.env.ADS_MAS_STORAGE_DIR || process.env.ADS_KIT_STORAGE_DIR;
  return override ? path.resolve(override) : path.resolve(PROJECT_ROOT, 'storage');
}

export const DEFAULT_CONFIG = {
  customerId: '',
  clientId: '',
  clientSecret: '',
  refreshToken: '',
  googleAdsVersion: 'v26',
  loginCustomerId: '',
  accessToken: '',
  tokenExpiry: 0,
  geminiApiKey: 'antigravity',
  bigQuery: {
    enabled: false,
    projectId: '',
    datasetId: 'swa_ads_mas',
    location: 'us-central1',
    gcloudAccount: '',
    credentialsPath: '',
    autoPushOnRun: false
  }
};

/**
 * Loads configuration from config.json and merges environment variable overrides.
 * Drop-in compatible with SlavaWagner/ai-ads-pipeline and SlavaWagner/ads-automation-kit.
 */
export function getConfig() {
  const configPath = resolveConfigPath();
  let fileConfig = {};
  try {
    if (fs.existsSync(configPath)) {
      const data = fs.readFileSync(configPath, 'utf8');
      fileConfig = JSON.parse(data);
    }
  } catch (error) {
    console.error(`[ads-multi-agent-system] Error reading config.json (${configPath}):`, error.message);
  }

  const merged = {
    ...DEFAULT_CONFIG,
    ...fileConfig,
    bigQuery: {
      ...DEFAULT_CONFIG.bigQuery,
      ...(fileConfig.bigQuery || {})
    }
  };

  if (process.env.GOOGLE_ADS_CUSTOMER_ID) merged.customerId = process.env.GOOGLE_ADS_CUSTOMER_ID;
  if (process.env.GOOGLE_ADS_DEVELOPER_TOKEN) merged.developerToken = process.env.GOOGLE_ADS_DEVELOPER_TOKEN;
  if (process.env.GOOGLE_ADS_CLIENT_ID) merged.clientId = process.env.GOOGLE_ADS_CLIENT_ID;
  if (process.env.GOOGLE_ADS_CLIENT_SECRET) merged.clientSecret = process.env.GOOGLE_ADS_CLIENT_SECRET;
  if (process.env.GOOGLE_ADS_REFRESH_TOKEN) merged.refreshToken = process.env.GOOGLE_ADS_REFRESH_TOKEN;
  if (process.env.GOOGLE_ADS_LOGIN_CUSTOMER_ID) merged.loginCustomerId = process.env.GOOGLE_ADS_LOGIN_CUSTOMER_ID;
  if (process.env.GOOGLE_ADS_API_VERSION) merged.googleAdsVersion = process.env.GOOGLE_ADS_API_VERSION;
  if (process.env.GEMINI_API_KEY) merged.geminiApiKey = process.env.GEMINI_API_KEY;
  if (process.env.SWA_BQ_PROJECT_ID) merged.bigQuery.projectId = process.env.SWA_BQ_PROJECT_ID;
  if (process.env.SWA_BQ_DATASET_ID) merged.bigQuery.datasetId = process.env.SWA_BQ_DATASET_ID;
  if (process.env.SWA_BQ_LOCATION) merged.bigQuery.location = process.env.SWA_BQ_LOCATION;

  return merged;
}

export function saveConfig(config) {
  const configPath = resolveConfigPath();
  try {
    const dir = path.dirname(configPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const clean = {
      customerId: config.customerId || '',
      ...(config.developerToken && String(config.developerToken).trim()
        ? { developerToken: String(config.developerToken).trim() }
        : {}),
      clientId: config.clientId || '',
      clientSecret: config.clientSecret || '',
      refreshToken: config.refreshToken || '',
      googleAdsVersion: config.googleAdsVersion || 'v26',
      loginCustomerId: config.loginCustomerId || '',
      accessToken: config.accessToken || '',
      tokenExpiry: config.tokenExpiry || 0,
      geminiApiKey: config.geminiApiKey || 'antigravity',
      ...(config.bigQuery ? { bigQuery: { ...DEFAULT_CONFIG.bigQuery, ...config.bigQuery } } : {})
    };
    fs.writeFileSync(configPath, JSON.stringify(clean, null, 2), 'utf8');
    return true;
  } catch (error) {
    console.error(`[ads-multi-agent-system] Error saving config.json:`, error.message);
    return false;
  }
}

export async function refreshAccessToken() {
  const config = getConfig();
  if (!config.refreshToken) {
    throw new Error('No OAuth2 refreshToken found. Run "ads-multi-agent-system setup" or "ads-multi-agent-system auth" inside Antigravity CLI.');
  }
  if (!config.clientId || !config.clientSecret) {
    throw new Error('Missing clientId or clientSecret in config.json.');
  }

  try {
    const response = await axios.post('https://oauth2.googleapis.com/token', {
      client_id: config.clientId,
      client_secret: config.clientSecret,
      refresh_token: config.refreshToken,
      grant_type: 'refresh_token'
    });

    const { access_token, expires_in } = response.data;
    const nextConfig = {
      ...config,
      accessToken: access_token,
      // 300-second pre-expiry buffer matching SlavaWagner/ai-ads-pipeline
      tokenExpiry: Date.now() + ((expires_in || 3600) - 300) * 1000
    };

    saveConfig(nextConfig);
    return access_token;
  } catch (error) {
    const errorDetails = error.response ? JSON.stringify(error.response.data) : error.message;
    throw new Error(`Failed to refresh Google Ads OAuth2 access token: ${errorDetails}`);
  }
}

export async function getAccessToken() {
  const config = getConfig();
  if (!config.accessToken || !config.tokenExpiry || Date.now() >= config.tokenExpiry) {
    return await refreshAccessToken();
  }
  return config.accessToken;
}
