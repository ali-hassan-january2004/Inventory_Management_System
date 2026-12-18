export {};

declare global {
  namespace Express {
    interface Request {
      auth?: {
        userId: string;
        sessionId: string;
        csrfToken: string;
        email: string;
        name: string;
        mustChangePassword: boolean;
        roles: string[];
      };
    }
  }
}
