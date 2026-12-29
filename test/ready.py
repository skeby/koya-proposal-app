"""Opening a page in the browser tests."""


def wait_until_loaded(page):
    """Makes page.goto and page.reload wait for the content. Next.js shows a loading screen first and puts the page in
    its place a moment later, so a test that counted something straight away could look too early on a slow machine."""
    def after(open_page):
        def opened(*args, **kwargs):
            response = open_page(*args, **kwargs)
            page.wait_for_function("() => !document.querySelector('[role=status][aria-label=Loading]')")
            return response
        return opened
    page.goto, page.reload = after(page.goto), after(page.reload)
    return page
