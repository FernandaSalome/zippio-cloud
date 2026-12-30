export default () => ({
  port: parseInt(process.env.PORT ?? '3000', 10),

  jwt: {
    secret: process.env.JWT_SECRET ?? 'zippio_dev_secret_change_me',
    expiresIn: process.env.JWT_EXPIRES_IN ?? '15m',
    refreshExpiresIn: process.env.JWT_REFRESH_EXPIRES_IN ?? '7d',
  },

  redis: {
    // REDIS_URL tiene prioridad (p. ej. rediss://... de Upstash o redis://redis:6379 en Docker).
    url: process.env.REDIS_URL,
    host: process.env.REDIS_HOST ?? 'localhost',
    port: parseInt(process.env.REDIS_PORT ?? '6379', 10),
    password: process.env.REDIS_PASSWORD,
  },

  // Reglas de negocio configurables
  fees: {
    deliveryBase: parseFloat(process.env.DELIVERY_FEE_BASE ?? '1.5'),
    deliveryPerKm: parseFloat(process.env.DELIVERY_FEE_PER_KM ?? '0.4'),
    serviceRate: parseFloat(process.env.SERVICE_FEE_RATE ?? '0.05'),
  },

  matching: {
    radiusKm: parseFloat(process.env.MATCH_RADIUS_KM ?? '5'),
    // ritmo estimado de reparto en ciudad (para ETA)
    kmPerMinute: parseFloat(process.env.KM_PER_MINUTE ?? '0.33'),
  },
});
