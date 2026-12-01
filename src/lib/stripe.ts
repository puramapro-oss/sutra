import Stripe from 'stripe'
import { requireEnv } from '@/lib/env'

let cachedClient: { key: string; stripe: Stripe } | undefined

export function getStripe(): Stripe {
  const key = requireEnv('STRIPE_SECRET_KEY', 'opérations Stripe')
  if (cachedClient?.key !== key) {
    cachedClient = { key, stripe: new Stripe(key) }
  }
  return cachedClient.stripe
}

export const STRIPE_PLANS = {
  starter: {
    name: 'Starter',
    monthlyPrice: 900,
    annualPrice: 8600,
    features: ['10 videos/mois', '720p', '10 templates', '1 reseau'],
  },
  creator: {
    name: 'Createur',
    monthlyPrice: 2900,
    annualPrice: 27800,
    features: ['50 videos/mois', '1080p', '3 voix clonees', '1 serie Autopilot', 'Sutra Studio complet', '3 reseaux'],
    popular: true,
  },
  empire: {
    name: 'Empire',
    monthlyPrice: 9900,
    annualPrice: 95000,
    features: ['Videos illimitees', '4K', 'Voix illimitees', '5 series Autopilot', 'Studio + export', 'Reseaux illimites'],
  },
}

export async function createCheckoutSession(params: {
  userId: string
  email: string
  plan: string
  billingPeriod: 'monthly' | 'annual'
  priceId: string
  referralCode?: string
  discountCoupon?: string
  crossPromoSource?: string
}): Promise<string> {
  const hasDiscount = Boolean(params.discountCoupon)

  const session = await getStripe().checkout.sessions.create({
    mode: 'subscription',
    payment_method_types: ['card'],
    ...(hasDiscount
      ? { discounts: [{ coupon: params.discountCoupon! }] }
      : { allow_promotion_codes: true }),
    customer_email: params.email,
    line_items: [{ price: params.priceId, quantity: 1 }],
    subscription_data: {
      metadata: { app_slug: 'sutra' },
    },
    metadata: {
      user_id: params.userId,
      app_slug: 'sutra',
      plan: params.plan,
      referral_code: params.referralCode ?? '',
      cross_promo_source: params.crossPromoSource ?? '',
      cross_promo_coupon: params.discountCoupon ?? '',
    },
    success_url: `${process.env.NEXT_PUBLIC_APP_URL}/confirmation?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${process.env.NEXT_PUBLIC_APP_URL}/pricing`,
  }, {
    // Cle stable sur la journee : un retry (timeout, double-clic) du meme
    // user pour le meme plan le meme jour renvoie la session deja creee au
    // lieu d'en creer une 2e. Expire avec la fenetre 24h de Stripe, donc ne
    // bloque jamais un reabonnement legitime ulterieur.
    idempotencyKey: `checkout:${params.userId}:${params.plan}:${params.billingPeriod}:${new Date().toISOString().slice(0, 10)}`,
  })

  return session.url!
}

export async function createPortalSession(customerId: string): Promise<string> {
  const session = await getStripe().billingPortal.sessions.create({
    customer: customerId,
    return_url: `${process.env.NEXT_PUBLIC_APP_URL}/settings`,
  })
  return session.url
}
