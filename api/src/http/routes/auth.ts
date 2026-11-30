import { Router } from 'express';
import { loginSchema, forgotPasswordSchema, resetPasswordSchema } from '@obcrm/shared';
import { validateBody, authenticate, csrfMw } from '../middleware.js';
import { rateLimit } from '../../lib/rateLimit.js';
import { config } from '../../config.js';
import * as authService from '../../services/auth.js';
import { usersRepo } from '../../repositories/users.js';
import { Errors } from '../../lib/errors.js';

export const authRouter = Router();

authRouter.post('/login',
  rateLimit({ bucket: 'login', perMinute: config().LOGIN_RATE_PER_MIN }),
  csrfMw, validateBody(loginSchema),
  async (req, res, next) => {
    try {
      const { user, accessToken, refreshToken } = await authService.login(req.body.username, req.body.password, req.ip, req.headers['user-agent']);
      authService.setAuthCookies(res, accessToken, refreshToken);
      res.json({ user: await authService.buildMe(user), accessToken, refreshToken });
    } catch (e) { next(e); }
  });

authRouter.post('/refresh', csrfMw, async (req, res, next) => {
  try {
    const token = authService.readRefreshCookie(req);
    if (!token) throw Errors.unauthorized('No refresh token');
    const { user, accessToken, refreshToken } = await authService.refresh(token, req.ip, req.headers['user-agent']);
    authService.setAuthCookies(res, accessToken, refreshToken);
    res.json({ user: await authService.buildMe(user), accessToken, refreshToken });
  } catch (e) { next(e); }
});

authRouter.post('/logout', csrfMw, async (req, res, next) => {
  try {
    await authService.logout(authService.readRefreshCookie(req), req.user?.id ?? null, req.user?.tenant_id ?? null, req.ip);
    authService.clearAuthCookies(res);
    res.json({ ok: true });
  } catch (e) { next(e); }
});

authRouter.get('/me', authenticate(), async (req, res, next) => {
  try { res.json({ user: await authService.buildMe(req.user!) }); } catch (e) { next(e); }
});

authRouter.post('/forgot-password',
  rateLimit({ bucket: 'forgot', perMinute: 3 }),
  csrfMw, validateBody(forgotPasswordSchema),
  async (req, res, next) => {
    try {
      await authService.forgotPassword(req.body.username, req.ip);
      res.json({ ok: true, message: 'If the account exists and is eligible, a reset email has been sent.' });
    } catch (e) { next(e); }
  });

authRouter.post('/reset-password',
  rateLimit({ bucket: 'reset', perMinute: 5 }),
  csrfMw, validateBody(resetPasswordSchema),
  async (req, res, next) => {
    try {
      await authService.resetPassword(req.body.token, req.body.password, req.ip);
      res.json({ ok: true });
    } catch (e) { next(e); }
  });

authRouter.post('/theme', csrfMw, authenticate(), async (req, res, next) => {
  try {
    const theme = req.body?.theme === 'dark' ? 'dark' : 'light';
    await usersRepo.update(req.user!.id, { theme_pref: theme });
    res.json({ ok: true, theme });
  } catch (e) { next(e); }
});
