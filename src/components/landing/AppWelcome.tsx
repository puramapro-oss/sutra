'use client'

import { useEffect, useState } from 'react'
import { LandingNav } from './LandingNav'
import { LandingHero } from './LandingHero'
import { LandingFeatures } from './LandingFeatures'
import { LandingHowItWorks } from './LandingHowItWorks'
import { LandingCTA } from './LandingCTA'
import { LandingFooter } from './LandingFooter'

export default function AppWelcome() {
  const [mounted, setMounted] = useState(false)
  useEffect(() => { queueMicrotask(() => setMounted(true)) }, [])

  return (
    <>
      <a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-[100] focus:rounded-md focus:bg-white focus:px-4 focus:py-3 focus:text-black focus:outline focus:outline-2 focus:outline-offset-2">
        Aller au contenu principal
      </a>
      <main id="main-content" tabIndex={-1} className="relative min-h-dvh bg-[#06050e] text-white overflow-x-hidden">
      <LandingNav />
      <LandingHero />
      <LandingFeatures />
      <LandingHowItWorks />
      <LandingCTA />
      <LandingFooter />

      {mounted && <span data-testid="landing-mounted" className="sr-only">mounted</span>}
      </main>
    </>
  )
}
