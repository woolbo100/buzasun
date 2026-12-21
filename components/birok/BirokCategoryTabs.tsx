'use client'

import React from 'react'
import Link from 'next/link'
import { clearBirokListRestoreState } from './BirokPostGridClient'

export interface BirokCategoryTabItem {
  name: string
  href: string
  active: boolean
}

interface BirokCategoryTabsProps {
  categories: BirokCategoryTabItem[]
}

export default function BirokCategoryTabs({ categories }: BirokCategoryTabsProps) {
  return (
    <div className="flex justify-center flex-wrap gap-2 md:gap-3 mb-12 border-b border-white/5 pb-6">
      {categories.map((cat) => (
        <Link
          key={cat.href}
          href={cat.href}
          onClick={() => clearBirokListRestoreState()}
          className={`px-5 py-2.5 rounded-full text-xs md:text-sm transition-all duration-300 font-medium tracking-wider border ${
            cat.active
              ? 'bg-[#BA8D7E] text-[#2D0A1E] border-[#BA8D7E] shadow-[0_0_15px_rgba(186,141,126,0.25)] font-bold'
              : 'bg-white/5 text-white/50 border-white/5 hover:text-white hover:bg-white/10 hover:border-white/10'
          }`}
        >
          {cat.name}
        </Link>
      ))}
    </div>
  )
}
