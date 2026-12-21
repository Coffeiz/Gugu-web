import type { FastifyInstance, FastifyRequest, preHandlerHookHandler } from 'fastify'
import { createOnboardingService, type OnboardingStore, resetOnboardingGuide } from '@gugu/core/onboarding'

export interface OnboardingRouteOptions {
  requireUser: preHandlerHookHandler
  ownerIdFromRequest(request: FastifyRequest): string
  store: OnboardingStore
}

export function registerOnboardingRoutes(app: FastifyInstance, options: OnboardingRouteOptions): void {
  const onboarding = createOnboardingService(options.store)
  app.get('/api/v1/onboarding/state', { preHandler: options.requireUser }, (request) =>
    onboarding.get(options.ownerIdFromRequest(request)))

  app.patch('/api/v1/onboarding/state', { preHandler: options.requireUser }, (request) =>
    onboarding.update(options.ownerIdFromRequest(request), request.body))

  app.post('/api/v1/onboarding/state/reopen', { preHandler: options.requireUser }, (request) =>
    onboarding.reopen(options.ownerIdFromRequest(request)))
}

export interface OnboardingResetGuideOptions {
  requireUser: preHandlerHookHandler
  ownerIdFromRequest(request: FastifyRequest): string
  store: OnboardingStore
}

/** 入口要求用户已认证，owner 由宿主注入。 */
export function registerOnboardingResetGuideRoute(app: FastifyInstance, options: OnboardingResetGuideOptions): void {
  app.post('/api/v1/onboarding/dev/reset-guide', { preHandler: options.requireUser }, request =>
    resetOnboardingGuide(options.store, options.ownerIdFromRequest(request)))
}
