import { Router, type Request, type RequestHandler } from 'express';
import { rateLimit } from 'express-rate-limit';
import type { PassportStatic } from 'passport';
import type { DatabaseService } from '../database.js';
import { toAuthResponse } from '../utils/publicUser.js';

export interface AuthRouterDependencies {
  /** Database service used for local account creation and lookup. */
  db: DatabaseService;
  /** Configured passport instance (see server/auth.ts). */
  passport: PassportStatic;
}

/**
 * Builds the authentication router: local registration/login, the Google and
 * Discord OAuth entry points and callbacks, logout, the current-user probe, and
 * the gateway session check.
 *
 * Mounted at the application root so the routes keep their `/auth/...` paths.
 */
export function createAuthRouter({
  db,
  passport,
}: AuthRouterDependencies): Router {
  const router = Router();
  const authRateLimit = rateLimit({
    windowMs: 60_000,
    limit: 600,
    standardHeaders: false,
    legacyHeaders: false,
    validate: { xForwardedForHeader: false },
  });
  router.use(authRateLimit);

  // Local account registration
  router.post('/auth/register', async (req, res) => {
    try {
      const { email, password, displayName } = req.body || {};

      if (!email || typeof email !== 'string') {
        return res.status(400).json({ error: 'Email is required' });
      }
      const normalizedEmail = email.toLowerCase().trim();
      const atIdx = normalizedEmail.indexOf('@');
      const dotIdx = normalizedEmail.lastIndexOf('.');
      if (
        atIdx < 1 ||
        dotIdx <= atIdx + 1 ||
        dotIdx >= normalizedEmail.length - 1
      ) {
        return res.status(400).json({ error: 'Invalid email format' });
      }

      if (!password || typeof password !== 'string') {
        return res.status(400).json({ error: 'Password is required' });
      }
      if (password.length < 8 || password.length > 128) {
        return res
          .status(400)
          .json({ error: 'Password must be between 8 and 128 characters' });
      }

      const existing = await db.getUserByEmail(normalizedEmail);
      if (existing) {
        return res.status(409).json({
          error:
            existing.provider === 'local'
              ? 'Account already exists. Please sign in.'
              : `Account exists via ${existing.provider}. Please sign in with ${existing.provider}.`,
        });
      }

      const user = await db.createLocalUser(
        normalizedEmail,
        password,
        displayName,
      );

      req.login(user, (err) => {
        if (err) {
          console.error('Login after register failed', err);
          return res.status(500).json({ error: 'Login failed' });
        }
        res.json(toAuthResponse(user));
      });
    } catch (error) {
      console.error('Registration failed:', error);
      res.status(500).json({ error: 'Registration failed' });
    }
  });

  // Local account login
  router.post('/auth/login', async (req, res) => {
    try {
      const { email, password } = req.body || {};

      if (
        !email ||
        typeof email !== 'string' ||
        !password ||
        typeof password !== 'string'
      ) {
        return res
          .status(400)
          .json({ error: 'Email and password are required' });
      }

      const normalizedEmail = email.toLowerCase().trim();
      const user = await db.validateLocalLogin(normalizedEmail, password);

      if (!user) {
        return res.status(401).json({ error: 'Invalid credentials' });
      }

      req.login(user, (err) => {
        if (err) {
          console.error('Login failed', err);
          return res.status(500).json({ error: 'Login failed' });
        }

        res.json(toAuthResponse(user));
      });
    } catch (error) {
      console.error('Login error:', error);
      res.status(500).json({ error: 'Login failed' });
    }
  });

  type OAuthSession = NonNullable<Request['session']> & {
    oauthReturnTo?: string;
  };

  type AllowedReturnPrefix =
    | '/codex-dm'
    | '/forge'
    | '/lobby'
    | '/play'
    | '/dashboard'
    | '/campaign-home'
    | '/admin';

  const toAllowedReturnPrefix = (
    segment: string,
  ): AllowedReturnPrefix | undefined => {
    switch (segment) {
      case '/codex-dm':
      case '/forge':
      case '/lobby':
      case '/play':
      case '/dashboard':
      case '/campaign-home':
      case '/admin':
        return segment;
      default:
        return undefined;
    }
  };

  const parseSafeInternalReturnTo = (
    raw: unknown,
  ): { prefix: AllowedReturnPrefix; rest: string } | undefined => {
    if (typeof raw !== 'string') return undefined;
    const trimmed = raw.trim();
    if (
      !trimmed.startsWith('/') ||
      trimmed.startsWith('//') ||
      trimmed.includes('\\')
    ) {
      return undefined;
    }
    for (let i = 0; i < trimmed.length; i += 1) {
      const code = trimmed.charCodeAt(i);
      if (code < 32 || code === 127) return undefined;
    }
    const match = /^(\/[a-z-]+)(?:$|[/?#])/.exec(trimmed);
    const prefix = match ? toAllowedReturnPrefix(match[1]) : undefined;
    if (!prefix) return undefined;
    let parsed: URL;
    try {
      parsed = new URL(trimmed, 'https://nexus.internal');
    } catch {
      return undefined;
    }
    if (
      parsed.origin !== 'https://nexus.internal' ||
      (parsed.pathname !== prefix && !parsed.pathname.startsWith(`${prefix}/`))
    ) {
      return undefined;
    }
    return {
      prefix,
      rest: `${parsed.pathname.slice(prefix.length)}${parsed.search}${parsed.hash}`,
    };
  };

  const captureOAuthReturnTo: RequestHandler = (req, _res, next) => {
    const safeReturnTo = parseSafeInternalReturnTo(req.query.returnTo);
    const session = req.session as OAuthSession | undefined;
    if (session) {
      if (safeReturnTo) {
        session.oauthReturnTo = `${safeReturnTo.prefix}${safeReturnTo.rest}`;
      } else {
        delete session.oauthReturnTo;
      }
    }
    next();
  };

  const consumeOAuthRedirect = (req: Request): string => {
    const session = req.session as OAuthSession | undefined;
    const safe = parseSafeInternalReturnTo(session?.oauthReturnTo);
    if (session) {
      delete session.oauthReturnTo;
    }
    if (safe) {
      if (process.env.FRONTEND_URL) {
        try {
          const origin = new URL(process.env.FRONTEND_URL).origin;
          return `${origin}${safe.prefix}${safe.rest}`;
        } catch {
          return `${safe.prefix}${safe.rest}`;
        }
      }
      return `${safe.prefix}${safe.rest}`;
    }
    return (
      process.env.FRONTEND_URL ||
      (process.env.NODE_ENV === 'production'
        ? '/campaign-home'
        : 'http://localhost:5173/campaign-home')
    );
  };

  router.get(
    '/auth/google',
    captureOAuthReturnTo,
    passport.authenticate('google', { scope: ['profile', 'email'] }),
  );
  router.get('/auth/google/callback', (req, res, next) => {
    passport.authenticate(
      'google',
      (err: unknown, user: Express.User | false, info?: unknown) => {
        if (err) {
          console.error('Google OAuth callback failed:', err);
          return res.redirect('/?oauthError=google_auth_error');
        }

        if (!user) {
          const message = (info as { message?: unknown } | undefined)?.message;
          if (message === 'account_deactivated') {
            console.warn('Google OAuth failed: account deactivated');
            return res.redirect('/?oauthError=account_deactivated');
          }
          console.warn('Google OAuth failed: no user returned', info);
          return res.redirect('/?oauthError=google_no_user');
        }

        req.login(user, (loginErr) => {
          if (loginErr) {
            console.error('Google OAuth session creation failed:', loginErr);
            return res.redirect('/?oauthError=google_session_error');
          }

          res.redirect(consumeOAuthRedirect(req));
        });
      },
    )(req, res, next);
  });
  router.get(
    '/auth/discord',
    captureOAuthReturnTo,
    passport.authenticate('discord'),
  );
  router.get('/auth/discord/callback', (req, res, next) => {
    passport.authenticate(
      'discord',
      (err: unknown, user: Express.User | false, info?: unknown) => {
        if (err) {
          console.error('Discord OAuth callback failed:', err);
          return res.redirect('/');
        }
        if (!user) {
          const message = (info as { message?: unknown } | undefined)?.message;
          if (message === 'account_deactivated') {
            console.warn('Discord OAuth failed: account deactivated');
            return res.redirect('/?oauthError=account_deactivated');
          }
          return res.redirect('/');
        }
        req.login(user, (loginErr) => {
          if (loginErr) {
            console.error('Discord OAuth session creation failed:', loginErr);
            return res.redirect('/');
          }
          res.redirect(consumeOAuthRedirect(req));
        });
      },
    )(req, res, next);
  });
  router.get('/auth/logout', (req, res, next) => {
    req.logout((err) => {
      if (err) {
        return next(err);
      }
      res.redirect('/');
    });
  });
  // Gate for the gateway's nginx `auth_request` (docker/nginx.conf). Body-less
  // and profile-free because nginx only reads the status. Guest sessions do
  // not pass: anyone can mint one anonymously via POST /api/guest-users.
  router.get('/auth/session-check', (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.status(req.isAuthenticated() ? 204 : 401).end();
  });

  router.get('/auth/me', async (req, res) => {
    if (req.isAuthenticated()) {
      try {
        const user = req.user as { id: string };
        const profile = await db.getUserProfile(user.id);
        if (!profile) {
          res.status(404).json({ error: 'User profile not found' });
          return;
        }
        res.json(toAuthResponse(profile));
      } catch (error) {
        console.error('Failed to fetch user profile for /auth/me:', error);
        res.status(500).json({ error: 'Failed to fetch user profile' });
      }
    } else {
      res.status(401).json({ message: 'Not authenticated' });
    }
  });

  return router;
}
