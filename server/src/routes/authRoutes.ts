import { Router } from 'express';
import {
  createEvalUserAndToken,
  emailExists,
  issueTokenForUser,
  listDemoUsers,
  loginUser,
  requireAuth,
  signupUser,
  updateUserProfile,
  type AuthedRequest,
} from '../auth.js';
import { CommerceError } from '../guardrails.js';
import { generateAndSendSignupOtp } from '../otp.js';

export const authRoutes = Router();

/**
 * REQUIRED CONTRACT FOR AUTOMATED TESTS:
 * POST /api/eval/token
 * Body: {"diet": "veg" | "jain" | "eggetarian" | "nonveg", "allergens": [...], "city": "...", "budget": 500}
 * Creates a fresh isolated user with that profile and returns {"token": "..."} usable as MCP bearer token.
 */
authRoutes.post('/eval/token', (req, res) => {
  try {
    const body = req.body || {};
    const result = createEvalUserAndToken({
      diet: body.diet,
      allergens: body.allergens,
      city: body.city,
      budget: body.budget,
      default_budget: body.default_budget,
      address: body.address,
      name: body.name,
    });
    res.status(201).json({
      token: result.token,
      user_id: result.user_id,
      profile: {
        diet: result.profile.diet,
        allergens: result.profile.allergens,
        city: result.profile.city,
        address: result.profile.address,
        budget: result.profile.default_budget,
      },
    });
  } catch (err) {
    if (err instanceof CommerceError) {
      res.status(err.status).json({ error: { code: err.code, message: err.message } });
      return;
    }
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Failed to create eval token.' } });
  }
});

authRoutes.get('/auth/demos', (_req, res) => {
  res.json({ demos: listDemoUsers() });
});

authRoutes.post('/auth/send-otp', async (req, res) => {
  try {
    const email = String(req.body?.email || '').trim().toLowerCase();
    const name = req.body?.name ? String(req.body.name) : undefined;
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      res.status(400).json({ error: { code: 'INVALID_EMAIL', message: 'Please enter a valid email address.' } });
      return;
    }
    if (emailExists(email)) {
      res.status(409).json({ error: { code: 'EMAIL_EXISTS', message: 'An account with this email already exists. Please sign in instead.' } });
      return;
    }
    const result = await generateAndSendSignupOtp(email, name);
    res.json(result);
  } catch (err) {
    if (err instanceof CommerceError) {
      res.status(err.status).json({ error: { code: err.code, message: err.message } });
      return;
    }
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Could not send verification code.' } });
  }
});

authRoutes.post('/auth/signup', (req, res) => {
  try {
    const result = signupUser(req.body || {});
    res.status(201).json(result);
  } catch (err) {
    if (err instanceof CommerceError) {
      res.status(err.status).json({ error: { code: err.code, message: err.message } });
      return;
    }
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Signup failed.' } });
  }
});

authRoutes.post('/auth/login', (req, res) => {
  try {
    const { email, password } = req.body || {};
    const result = loginUser(String(email || ''), String(password || ''));
    res.json(result);
  } catch (err) {
    if (err instanceof CommerceError) {
      res.status(err.status).json({ error: { code: err.code, message: err.message } });
      return;
    }
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Login failed.' } });
  }
});

authRoutes.get('/profile', requireAuth, (req: AuthedRequest, res) => {
  res.json({ user: req.user });
});

authRoutes.put('/profile', requireAuth, (req: AuthedRequest, res) => {
  try {
    const updated = updateUserProfile(req.user!.id, req.body || {});
    // Reissue a fresh signed token so updated city/diet/allergens/budget stay synced across all requests & containers
    const token = issueTokenForUser(updated.id, 'web');
    res.json({ user: updated, token });
  } catch (err) {
    if (err instanceof CommerceError) {
      res.status(err.status).json({ error: { code: err.code, message: err.message } });
      return;
    }
    res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'Failed to update profile.' } });
  }
});
