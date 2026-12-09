const {
  S3Client,
  PutObjectCommand,
  HeadObjectCommand
} = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');
const {
  SecretsManagerClient,
  GetSecretValueCommand
} = require('@aws-sdk/client-secrets-manager');
const crypto = require('crypto');

const region = process.env.AWS_REGION || 'eu-north-1';
const s3 = new S3Client({ region });
const secrets = new SecretsManagerClient({ region });

async function generateUploadUrl(objectKey, contentType) {
  return getSignedUrl(s3, new PutObjectCommand({
    Bucket: process.env.UPLOADS_BUCKET,
    Key: objectKey,
    ContentType: contentType
  }), { expiresIn: 900 });
}

async function objectExists(objectKey) {
  await s3.send(new HeadObjectCommand({ Bucket: process.env.UPLOADS_BUCKET, Key: objectKey }));
  return true;
}

async function getPrivateKey() {
  const response = await secrets.send(new GetSecretValueCommand({
    SecretId: process.env.CF_SECRET_NAME
  }));
  if (response.SecretString) {
    try {
      const parsed = JSON.parse(response.SecretString);
      return parsed.private_key || parsed.privateKey || parsed;
    } catch {
      return response.SecretString;
    }
  }
  return Buffer.from(response.SecretBinary).toString('utf8');
}

function cloudFrontBase64(buffer) {
  return buffer.toString('base64')
    .replace(/\+/g, '-')
    .replace(/=/g, '_')
    .replace(/\//g, '~');
}

async function cloudFrontSignedCookies(resourcePath, expiresSeconds = 3600) {
  const privateKey = await getPrivateKey();
  const expires = Math.floor(Date.now() / 1000) + expiresSeconds;
  const policy = JSON.stringify({
    Statement: [{
      Resource: `https://${process.env.CF_DOMAIN}${resourcePath}*`,
      Condition: { DateLessThan: { 'AWS:EpochTime': expires } }
    }]
  });
  const policyBase64 = cloudFrontBase64(Buffer.from(policy));
  const signature = cloudFrontBase64(crypto.sign('RSA-SHA1', Buffer.from(policy), privateKey));

  return {
    expires,
    cookies: {
      'CloudFront-Policy': policyBase64,
      'CloudFront-Key-Pair-Id': process.env.CF_KEY_PAIR_ID,
      'CloudFront-Signature': signature
    }
  };
}

module.exports = {
  generateUploadUrl,
  objectExists,
  cloudFrontSignedCookies
};
