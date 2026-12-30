"""Opening a page in the browser tests."""
from playwright.sync_api import TimeoutError


def wait_until_loaded(page):
    """Makes page.goto and page.reload wait for the content. Next.js shows a loading screen first and puts the page in
    its place a moment later, so a test that counted something straight away could look too early on a slow machine.
    It also waits until React answers clicks in the navbar: a click in the first quarter of a second is lost."""
    def after(open_page):
        def opened(*args, **kwargs):
            response = open_page(*args, **kwargs)
            page.wait_for_function("() => !document.querySelector('[role=status][aria-label=Loading]')")
            page.wait_for_function("() => { const b = document.querySelector('#content header button'); return !b || Object.keys(b).some((key) => key.startsWith('__react')) }")
            return response
        return opened
    page.goto, page.reload = after(page.goto), after(page.reload)

    wait_for_url = page.wait_for_url
    def arrived(*args, **kwargs):
        try:
            return wait_for_url(*args, **kwargs)
        except TimeoutError:
            print(f"STUCK at {page.url}, which shows: {page.inner_text('body')[:600]}", flush=True)
            raise
    page.wait_for_url = arrived
    return page
