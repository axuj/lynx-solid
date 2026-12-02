import './polyfills'
import { render } from '@lynx-solid/runtime'
import { RouterProvider } from '@tanstack/solid-router'
import { router } from './router'
import '../hn/hn.css'

render(() => <RouterProvider router={router} />)
