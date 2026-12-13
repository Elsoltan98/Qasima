// Runs before every e2e file: point the app at the throwaway test database.
process.env.NODE_ENV = 'test';
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? 'postgres://qasima:qasima@localhost:5432/qasima_test';
process.env.JWT_SECRET = 'test-secret-test-secret-test-secret-1234';
process.env.APP_URL = 'http://web.test';
process.env.WEB_ORIGIN = 'http://web.test';
process.env.PAYMENT_PROVIDER = 'demo';
