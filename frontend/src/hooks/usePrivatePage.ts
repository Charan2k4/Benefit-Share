import { useEffect } from 'react'

const META = { robots: 'noindex, nofollow', referrer: 'no-referrer' }

/** For pages behind a secret link: not for search engines, and the address is not passed on to other sites. */
export function usePrivatePage() {
  useEffect(() => {
    const tags = Object.entries(META).map(([name, content]) => {
      const tag = document.createElement('meta')
      tag.name = name
      tag.content = content
      document.head.appendChild(tag)
      return tag
    })
    return () => tags.forEach((tag) => tag.remove())
  }, [])
}
