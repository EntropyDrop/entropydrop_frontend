const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const vm = require('node:vm');
const { build } = require('esbuild');
const { JSDOM } = require('jsdom');
const React = require('react');
const { MemoryRouter, Routes, Route } = require('react-router-dom');

const projectRoot = path.resolve(__dirname, '..');

const compiled = build({
    stdin: {
        contents: `
            export { FigurePage } from './src/pages/FigurePage';
            export { CollectionPage } from './src/pages/CollectionPage';
            export { useForumActions } from './src/pages/figure/useForumActions';
            export { PostDetailView } from './src/pages/figure/PostDetailView';
            export { CommentNode } from './src/pages/figure/CommentNode';
            export { CreatePostForm } from './src/pages/figure/CreatePostForm';
            export { default as en } from './src/constants/locales/en';
            export { default as zhHans } from './src/constants/locales/zh-hans';
        `,
        resolveDir: projectRoot,
        loader: 'tsx',
    },
    bundle: true,
    write: false,
    platform: 'node',
    format: 'cjs',
    jsx: 'automatic',
    supported: { 'dynamic-import': false },
    external: ['react', 'react/jsx-runtime', 'react-dom', 'react-router-dom', 'guest-guard-stubs'],
    define: {
        'import.meta.env': JSON.stringify({
            VITE_API_BASE_URL: 'https://api.example.test',
            VITE_GOOGLE_CLIENT_ID: '',
            DEV: false,
        }),
    },
    plugins: [{
        name: 'guest-guard-stubs',
        setup(b) {
            b.onResolve({
                filter: /^(?:@iconify\/react|framer-motion)$|\/components\/(?:SEO|Skin2DImg|MCModal|LoadingPlaceholder|ArticleMarkdown|MarkdownEditor|SkinAvatarImage|GoogleSignInButton)$/,
            }, () => ({ path: 'guest-guard-stubs', external: true }));
        },
    }],
}).then(result => result.outputFiles[0].text);

function json(data, status = 200) {
    return new Response(JSON.stringify(data), {
        status,
        headers: { 'Content-Type': 'application/json' },
    });
}

async function setupEnv({ url = 'https://app.example.test/figure/discussions', fetchImpl, token = null } = {}) {
    const dom = new JSDOM('<div id="root"></div>', { url });
    const { window } = dom;
    if (token) window.localStorage.setItem('token', token);

    const requests = [];
    let confirmCalls = 0;
    let editorRenderCount = 0;

    const wrappedFetch = async (input, init = {}) => {
        const parsed = new URL(String(input), url);
        requests.push({
            pathname: parsed.pathname,
            search: parsed.search,
            method: (init.method || 'GET').toUpperCase(),
            headers: init.headers,
        });
        if (fetchImpl) return fetchImpl(parsed, init);
        return json({});
    };

    const stubs = {
        Icon: ({ icon }) => React.createElement('svg', { 'data-icon': icon }),
        AnimatePresence: ({ children }) => children,
        motion: { div: ({ children, initial, animate, exit, transition, ...props }) => React.createElement('div', props, children) },
        SEO: ({ title }) => React.createElement('span', { 'data-page-title': title }),
        Skin2DImg: () => null,
        MCModal: () => null,
        LoadingPlaceholder: () => React.createElement('div', { 'data-loading': 'true' }),
        ArticleMarkdown: ({ content }) => React.createElement('div', null, content),
        MarkdownEditor: ({ value, onChange }) => {
            editorRenderCount += 1;
            return React.createElement('textarea', {
                'data-markdown-editor': 'true',
                value,
                onChange: e => onChange(e.target.value),
            });
        },
        SkinAvatarImage: () => null,
        GoogleSignInButton: ({ onSuccess }) => React.createElement('button', {
            type: 'button',
            'data-google-signin': 'true',
            onClick: () => onSuccess({ credential: 'mock-google-credential' }),
        }, 'Continue with Google'),
    };

    const mod = { exports: {} };
    vm.runInNewContext(await compiled, {
        module: mod,
        exports: mod.exports,
        require: name => (name === 'guest-guard-stubs' ? stubs : require(name)),
        window,
        document: window.document,
        localStorage: window.localStorage,
        navigator: window.navigator,
        fetch: wrappedFetch,
        confirm: () => { confirmCalls += 1; return true; },
        alert: () => {},
        URL,
        URLSearchParams,
        Request,
        Response,
        Headers,
        FormData,
        Blob,
        AbortController,
        DOMException,
        atob,
        Event: window.Event,
        CustomEvent: window.CustomEvent,
        setTimeout: window.setTimeout.bind(window),
        clearTimeout: window.clearTimeout.bind(window),
        console,
    });

    const previous = {
        window: global.window,
        document: global.document,
        act: global.IS_REACT_ACT_ENVIRONMENT,
    };
    global.window = window;
    global.document = window.document;
    global.IS_REACT_ACT_ENVIRONMENT = true;

    const { createRoot } = require('react-dom/client');
    const node = window.document.getElementById('root');
    const root = createRoot(node);

    return {
        ...mod.exports,
        window,
        node,
        root,
        requests,
        getConfirmCalls: () => confirmCalls,
        getEditorRenderCount: () => editorRenderCount,
        render: element => React.act(async () => {
            root.render(element);
            await new Promise(resolve => setImmediate(resolve));
        }),
        async close() {
            await React.act(async () => root.unmount());
            global.window = previous.window;
            global.document = previous.document;
            global.IS_REACT_ACT_ENVIRONMENT = previous.act;
            window.close();
        },
    };
}

test('useForumActions blocks all write API requests when currentUser is null and opens guest auth prompt', async () => {
    const env = await setupEnv();
    try {
        let latestActions = null;
        const post = {
            id: 'p1', title: 'Hello', content: 'World', category: 'discussions',
            author: 'alice', likes: 3, isLiked: false, commentsCount: 1, views: 10, createdAt: 'now',
        };
        let setUserOuter = null;

        function Harness() {
            const [user, setUser] = React.useState(null);
            setUserOuter = setUser;
            const [posts, setPosts] = React.useState([post]);
            const [selectedPost, setSelectedPost] = React.useState(post);
            const [youtubeVideos, setYoutubeVideos] = React.useState([]);
            latestActions = env.useForumActions({
                data: {
                    posts, setPosts, totalPosts: 1, isLoading: false,
                    postPage: 1, setPostPage: () => {}, postPageSize: 10,
                    selectedPost, setSelectedPost,
                    comments: [], totalComments: 0, commentPage: 1, setCommentPage: () => {}, commentPageSize: 10,
                    youtubeVideos, setYoutubeVideos,
                    fetchPosts: async () => {},
                    fetchPostDetails: async () => {},
                    fetchComments: async () => {},
                },
                current: env.en,
                currentUser: user,
                activeCategory: 'discussions',
                navigate: () => {},
            });
            return null;
        }

        await env.render(React.createElement(Harness));

        let stopped = false;
        const fakeEvent = {
            preventDefault() {},
            stopPropagation() { stopped = true; },
        };

        await React.act(async () => {
            latestActions.setNewTitle('Guest Post');
            latestActions.setNewContent('Guest Body');
            latestActions.setNewVideoUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ');
            latestActions.setCommentText('Guest comment');
        });

        await React.act(async () => {
            await latestActions.handleCreatePost(fakeEvent);
            await latestActions.handleLikePost('p1', fakeEvent);
            await latestActions.handleAddComment(fakeEvent);
            const replyOk = await latestActions.handleCommentReply('c1', 'Guest reply');
            assert.equal(replyOk, false);
            await latestActions.handleDeletePost('p1');
            const catOk = await latestActions.handleUpdatePostCategory('p1', 'showcase');
            assert.equal(catOk, false);
            const titleOk = await latestActions.handleUpdatePostTitle('p1', 'New Title');
            assert.equal(titleOk, false);
            await latestActions.handleCreateVideo(fakeEvent);
            await latestActions.handleDeleteVideo('v1');
        });

        assert.equal(stopped, true, 'like handler must stop event propagation for guests');
        assert.equal(env.requests.length, 0, 'zero network requests may be sent by guests');
        assert.equal(env.getConfirmCalls(), 0, 'delete guards must intercept before confirm()');
        assert.equal(latestActions.isGuestAuthPromptOpen, true);
        assert.equal(latestActions.toastMessage, env.en.common.authRequired);

        // Once the user signs in, the guest auth prompt closes automatically.
        await React.act(async () => {
            setUserOuter({ id: 'u1', username: 'alice', is_admin: false, is_pro: false, terms_agreed: true });
        });
        assert.equal(latestActions.isGuestAuthPromptOpen, false);
    } finally {
        await env.close();
    }
});

for (const category of ['showcase', 'discussions', 'videos']) {
    test(`mobile ${category} content scrolls with the forum footer`, async () => {
        const route = `/figure/${category}`;
        const post = { id: 'p1', title: 'Print', category, author: 'maker', likes: 5 };
        const env = await setupEnv({
            url: `https://app.example.test${route}`,
            fetchImpl: async url => url.pathname === '/api/forum/videos'
                ? json([{ id: 'v1', youtubeId: 'example' }])
                : json({ posts: [post], total: 11 }),
        });
        try {
            await env.render(React.createElement(MemoryRouter, { initialEntries: [route] },
                React.createElement(Routes, null, React.createElement(Route, {
                    path: '/figure/:category', element: React.createElement(env.FigurePage, { current: env.en }),
                }))));
            await React.act(async () => { await new Promise(resolve => setTimeout(resolve, 350)); });

            const scroller = env.node.querySelector('footer').closest('.overflow-y-auto');
            const item = env.node.querySelector(category === 'videos' ? 'iframe' : 'h3');
            assert.ok(scroller && item);
            assert.equal(item.closest('.overflow-y-auto'), scroller);
            if (category === 'videos') return;

            scroller.scrollTop = 1200;
            const like = item.closest('.group').querySelector('[data-icon="pixelarticons:heart"]');
            await React.act(() => like.parentElement.click());
            const toast = env.window.document.querySelector('[role="status"]');
            assert.equal(toast.textContent, env.en.common.authRequired);
            assert.ok(!scroller.contains(toast));
            assert.equal(scroller.scrollTop, 1200);

            const next = [...scroller.querySelectorAll('button')].find(button => button.textContent === '>>');
            await React.act(() => next.click());
            assert.equal(scroller.scrollTop, 0);
        } finally { await env.close(); }
    });
}

test('FigurePage pre-intercepts guest Publish Post without loading editor and transitions into CreatePostForm after Google sign-in', async () => {
    const samplePost = {
        id: 'p1', title: 'Printed Creeper', content: 'Looks crisp!', category: 'discussions',
        author: 'maker', likes: 5, isLiked: false, commentsCount: 0, views: 20, createdAt: '1h ago',
    };
    const env = await setupEnv({
        url: 'https://app.example.test/figure/discussions',
        fetchImpl: async (url, init) => {
            if (url.pathname === '/api/forum/posts' && (!init.method || init.method === 'GET')) {
                return json({ posts: [samplePost], total: 1 });
            }
            if (url.pathname === '/api/auth/google' && init.method === 'POST') {
                return json({ access_token: 'fresh-access-token' });
            }
            if (url.pathname === '/api/users/me') {
                return json({ id: 'u1', username: 'maker', is_admin: false, is_pro: false, terms_agreed: true });
            }
            throw new Error(`Unexpected request: ${init.method || 'GET'} ${url.pathname}`);
        },
    });
    try {
        await env.render(React.createElement(
            MemoryRouter,
            { initialEntries: ['/figure/discussions'] },
            React.createElement(Routes, null,
                React.createElement(Route, {
                    path: '/figure/:category',
                    element: React.createElement(env.FigurePage, { current: env.en }),
                }),
            ),
        ));

        // Wait for debounced forum posts fetch (300ms)
        await React.act(async () => {
            await new Promise(resolve => setTimeout(resolve, 350));
        });

        // Guest clicking Like on a post triggers inline sign-in banner without sending POST /like
        const likeContainer = [...env.node.querySelectorAll('[data-icon="pixelarticons:heart"]')]
            .map(icon => icon.parentElement)
            .find(el => el && el.textContent.trim() === String(samplePost.likes));
        assert.ok(likeContainer, 'post card like button is rendered');
        await React.act(async () => {
            likeContainer.dispatchEvent(new env.window.MouseEvent('click', { bubbles: true }));
        });
        assert.ok(env.node.querySelector('[data-guest-auth-prompt="action"]'), 'inline guest auth prompt appears on guest like');
        assert.equal(env.requests.some(r => r.pathname.includes('/like')), false, 'must never send POST /like as guest');

        // Dismiss inline action banner
        const closeBannerBtn = env.node.querySelector(`[data-guest-auth-prompt="action"] button[aria-label="${env.en.figureForum.cancel}"]`);
        assert.ok(closeBannerBtn);
        await React.act(async () => {
            closeBannerBtn.dispatchEvent(new env.window.MouseEvent('click', { bubbles: true }));
        });
        assert.equal(env.node.querySelector('[data-guest-auth-prompt="action"]'), null);

        // Guest clicking Publish Post shows inline sign-in gate and does NOT mount MarkdownEditor / post form
        const publishBtn = [...env.node.querySelectorAll('button')].find(b => b.textContent === env.en.figureForum.publishPost);
        assert.ok(publishBtn, 'Publish Post button is visible');
        await React.act(async () => {
            publishBtn.dispatchEvent(new env.window.MouseEvent('click', { bubbles: true }));
        });
        assert.ok(env.node.querySelector('[data-guest-auth-prompt="create-post"]'), 'guest sees inline create-post sign-in gate');
        assert.equal(env.node.querySelector('[data-markdown-editor="true"]'), null, 'editor must not render for guests');
        assert.equal(env.getEditorRenderCount(), 0);
        assert.equal(env.requests.some(r => r.method === 'POST'), false, 'zero POST requests before signing in');

        // Signing in via inline GoogleSignInButton transitions seamlessly into CreatePostForm
        const signInBtn = env.node.querySelector('[data-guest-auth-prompt="create-post"] [data-google-signin="true"]');
        assert.ok(signInBtn, 'GenerationSignIn renders Google sign-in button');
        await React.act(async () => {
            signInBtn.dispatchEvent(new env.window.MouseEvent('click', { bubbles: true }));
            await new Promise(resolve => setTimeout(resolve, 20));
        });

        assert.equal(env.node.querySelector('[data-guest-auth-prompt="create-post"]'), null, 'guest gate closes after login');
        assert.ok(env.node.querySelector('[data-markdown-editor="true"]'), 'signed-in user automatically enters CreatePostForm');
    } finally {
        await env.close();
    }
});

test('CreatePostForm blocks direct guest rendering with inline sign-in prompt', async () => {
    const env = await setupEnv();
    try {
        await env.render(React.createElement(env.CreatePostForm, {
            current: env.en,
            currentUser: null,
            handleCreatePost: () => { throw new Error('must not submit as guest'); },
            newTitle: '', setNewTitle: () => {},
            newCategory: 'discussions', setNewCategory: () => {},
            newBodyType: 'Other/Unknown', setNewBodyType: () => {},
            newMultiColorType: 'Other/Unknown', setNewMultiColorType: () => {},
            newContent: '', setNewContent: () => {},
            setIsCreateFormOpen: () => {},
        }));

        assert.ok(env.node.querySelector('[data-guest-auth-prompt="create-post"]'));
        assert.ok(env.node.querySelector('[data-google-signin="true"]'));
        assert.equal(env.node.querySelector('form'), null, 'guest must not see post form');
        assert.equal(env.node.querySelector('[data-markdown-editor="true"]'), null);
    } finally {
        await env.close();
    }
});

test('PostDetailView and CommentNode replace root comment and nested reply forms with inline sign-in prompts for guests', async () => {
    const env = await setupEnv();
    try {
        const post = {
            id: 'p1', title: 'Print guide', content: 'Body text', category: 'discussions',
            author: 'alice', likes: 1, isLiked: false, commentsCount: 2, views: 5, createdAt: 'now',
        };
        const comments = [{
            id: 'c1', author: 'bob', content: 'Top comment', createdAt: '1m ago',
            replies: [{
                id: 'c2', author: 'carol', content: 'Nested reply', createdAt: 'just now', replies: [],
            }],
        }];
        let replyCalls = 0;
        let setUserOuter = null;

        function DetailHarness() {
            const [user, setUser] = React.useState(null);
            setUserOuter = setUser;
            return React.createElement(MemoryRouter, null, React.createElement(env.PostDetailView, {
                selectedPost: post,
                activeCategory: 'discussions',
                commentText: '',
                setCommentText: () => {},
                handleAddComment: () => { throw new Error('guest cannot submit root comment'); },
                comments,
                commentPage: 1,
                setCommentPage: () => {},
                totalComments: 2,
                commentPageSize: 10,
                handleLikePost: () => {},
                handleCommentReply: async () => { replyCalls += 1; return true; },
                current: env.en,
                currentUser: user,
                handleDeletePost: () => {},
                handleUpdatePostCategory: async () => true,
                handleUpdatePostTitle: async () => true,
            }));
        }

        await env.render(React.createElement(DetailHarness));

        // Root comment form must be hidden and replaced with inline sign-in banner
        assert.ok(env.node.querySelector('[data-guest-auth-prompt="comment"]'), 'root comment shows guest sign-in prompt');
        assert.ok(env.node.querySelector('[data-guest-auth-prompt="comment"] [data-google-signin="true"]'));
        assert.equal(env.node.querySelector(`input[placeholder="${env.en.figureForum.writeComment}"]`), null, 'root comment input hidden for guest');

        // Both top-level and nested Reply buttons show inline sign-in prompt instead of reply input form
        const replyBtns = [...env.node.querySelectorAll('button')].filter(b => b.textContent.includes('Reply'));
        assert.equal(replyBtns.length, 2, 'top-level and nested comment both have Reply trigger');

        await React.act(async () => {
            replyBtns[0].dispatchEvent(new env.window.MouseEvent('click', { bubbles: true }));
            replyBtns[1].dispatchEvent(new env.window.MouseEvent('click', { bubbles: true }));
        });

        const guestReplyPrompts = env.node.querySelectorAll('[data-guest-auth-prompt="reply"]');
        assert.equal(guestReplyPrompts.length, 2, 'both top-level and nested comments render inline guest sign-in prompts');
        assert.equal(env.node.querySelector('input[placeholder="Write a reply..."]'), null, 'no reply input rendered for guests');
        assert.equal(replyCalls, 0);

        // Signing in automatically upgrades both the root comment banner and open reply prompts into forms
        await React.act(async () => {
            setUserOuter({ id: 'u1', username: 'alice', is_admin: false, is_pro: false, terms_agreed: true });
        });
        assert.equal(env.node.querySelector('[data-guest-auth-prompt="comment"]'), null);
        assert.equal(env.node.querySelector('[data-guest-auth-prompt="reply"]'), null);
        assert.ok(env.node.querySelector(`input[placeholder="${env.en.figureForum.writeComment}"]`));
        assert.equal(env.node.querySelectorAll('input[placeholder="Write a reply..."]').length, 2);
    } finally {
        await env.close();
    }
});

for (const routePath of [
    '/skin/collection',
    '/skin/collection/99',
    '/skin/collection/99/creations_public',
    '/skin/collection?id=shared-99',
]) {
    test(`CollectionPage guest view on ${routePath} renders sign-in prompt, /skin/ link, Footer, and sends zero authenticated API calls`, async () => {
        const env = await setupEnv({
            url: `https://app.example.test${routePath}`,
            fetchImpl: async (url, init) => {
                if (url.pathname === '/api/auth/google' && init.method === 'POST') {
                    return json({ access_token: 'collection-token' });
                }
                if (url.pathname === '/api/users/me') {
                    return json({ id: '42', is_pro: false });
                }
                if (url.pathname === '/api/users/99/profile') {
                    return json({ id: '99', username: 'Alex', picture: null, skin_url: null });
                }
                if (url.pathname === '/api/users/99/collections' || url.pathname === '/api/collections') {
                    return json({ items: [], original_items: [], page: 1, total_pages: 1, total: 0 });
                }
                if (url.pathname === '/api/collections/items') {
                    return json({ items: [], page: 1, total_pages: 1, total: 0 });
                }
                throw new Error(`Unexpected request: ${init.method || 'GET'} ${url.pathname}`);
            },
        });
        try {
            await env.render(React.createElement(
                MemoryRouter,
                { initialEntries: [routePath] },
                React.createElement(Routes, null,
                    React.createElement(Route, { path: '/skin/collection', element: React.createElement(env.CollectionPage, { current: env.en }) }),
                    React.createElement(Route, { path: '/skin/collection/:userId', element: React.createElement(env.CollectionPage, { current: env.en }) }),
                    React.createElement(Route, { path: '/skin/collection/:userId/:collectionId', element: React.createElement(env.CollectionPage, { current: env.en }) }),
                ),
            ));

            assert.equal(env.requests.length, 0, 'guest collection page must send zero API calls');
            assert.ok(env.node.querySelector('[data-guest-auth-prompt="collection"]'));
            assert.equal(env.node.querySelector('h1')?.textContent, env.en.common.authRequired);
            assert.ok(env.node.textContent.includes(env.en.collection.loginPrompt));
            assert.ok(env.node.querySelector('[data-google-signin="true"]'), 'GenerationSignIn Google button present');

            const discoverLink = env.node.querySelector('a[href="/skin/"]');
            assert.ok(discoverLink, 'direct link to /skin/ discovery page present');
            assert.ok(discoverLink.textContent.includes(env.en.generate.discoverPublicSkins));

            assert.ok(env.node.querySelector('footer'), 'complete Footer rendered');

            // Clicking Google Sign-In signs the user in and exits the guest wall
            const signInBtn = env.node.querySelector('[data-google-signin="true"]');
            await React.act(async () => {
                signInBtn.dispatchEvent(new env.window.MouseEvent('click', { bubbles: true }));
                await new Promise(resolve => setTimeout(resolve, 20));
            });

            assert.equal(env.node.querySelector('[data-guest-auth-prompt="collection"]'), null, 'guest wall clears after sign-in');
            assert.ok(env.requests.some(r => r.pathname === '/api/auth/google' && r.method === 'POST'));
            assert.ok(env.requests.some(r => r.pathname === '/api/users/me'));
        } finally {
            await env.close();
        }
    });
}
