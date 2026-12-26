const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const vm = require('node:vm');
const { build } = require('esbuild');
const { JSDOM } = require('jsdom');

const initialDOM = new JSDOM('<div></div>');
global.window = initialDOM.window;
global.document = initialDOM.window.document;
const React = require('react');
const { createRoot } = require('react-dom/client');

const compiled = build({
    stdin: {
        contents: `
            export { useForumActions } from './src/pages/figure/useForumActions';
            export { CommentNode } from './src/pages/figure/CommentNode';
            export { PostDetailView } from './src/pages/figure/PostDetailView';
            export { CreatePostForm } from './src/pages/figure/CreatePostForm';
            export { default as en } from './src/constants/locales/en';
        `,
        resolveDir: path.resolve(__dirname, '..'),
        loader: 'tsx',
    },
    bundle: true,
    write: false,
    platform: 'node',
    format: 'cjs',
    jsx: 'automatic',
    external: ['react', 'react/jsx-runtime', 'react-dom', 'react-router-dom', '@iconify/react'],
    plugins: [{
        name: 'forum-boundaries',
        setup(b) {
            b.onResolve({ filter: /\/utils\/api$|\/components\/(ArticleMarkdown|MarkdownEditor|SkinAvatarImage)$/ }, args => ({ path: args.path, external: true }));
        },
    }],
}).then(result => result.outputFiles[0].text);

function deferred() {
    let resolve;
    const promise = new Promise(done => { resolve = done; });
    return { promise, resolve };
}

async function setupForum(options, run) {
    const dom = new JSDOM('<div id="root"></div>', { url: 'http://localhost/' });
    const prev = { window: global.window, document: global.document, act: global.IS_REACT_ACT_ENVIRONMENT };
    global.window = dom.window;
    global.document = dom.window.document;
    global.IS_REACT_ACT_ENVIRONMENT = true;

    const requests = [];
    const responses = options.responses || {};
    const mod = { exports: {} };
    vm.runInNewContext(await compiled, {
        module: mod,
        exports: mod.exports,
        console,
        AbortController,
        setTimeout,
        clearTimeout,
        confirm: () => true,
        window: dom.window,
        document: dom.window.document,
        require(name) {
            if (name.endsWith('/utils/api')) {
                return {
                    apiResponseJson: res => res.json(),
                    apiFetch: async (url, init = {}) => {
                        requests.push({ url, ...init });
                        const handler = responses[url] || responses[`${init.method || 'GET'} ${url}`];
                        if (typeof handler === 'function') return handler(init);
                        return { ok: true, status: 200, json: async () => ({}) };
                    },
                };
            }
            if (name.endsWith('/components/ArticleMarkdown')) return { ArticleMarkdown: ({ content }) => React.createElement('div', null, content) };
            if (name.endsWith('/components/MarkdownEditor')) return { MarkdownEditor: ({ value, onChange }) => React.createElement('textarea', { value, onChange: e => onChange(e.target.value) }) };
            if (name.endsWith('/components/SkinAvatarImage')) return { SkinAvatarImage: () => null };
            if (name === '@iconify/react') return { Icon: () => null };
            if (name === 'react-router-dom') return { useNavigate: () => () => {} };
            return require(name);
        },
    });

    const root = createRoot(document.getElementById('root'));
    try {
        await run({ ...mod.exports, root, dom, requests });
    } finally {
        await React.act(() => root.unmount());
        global.window = prev.window;
        global.document = prev.document;
        global.IS_REACT_ACT_ENVIRONMENT = prev.act;
        dom.window.close();
    }
}

test('FE-STU-17 & CONTRACT-3: useForumActions guards double-submits, normalizes structured 422/403 details, filters posts by activeCategory, and returns boolean results', async () => {
    const createPending = deferred();
    const likePending = deferred();
    let createMode = 'ok-showcase';
    let replyMode = 'fail-422';
    let titleMode = 'fail-403';

    await setupForum({
        responses: {
            'POST /api/forum/posts': async (init) => {
                await createPending.promise;
                const body = JSON.parse(init.body);
                if (createMode === 'ok-showcase') {
                    return { ok: true, status: 200, json: async () => ({ id: 'post-new', title: body.title, category: body.category, content: body.content, author: 'alice', likes: 0, isLiked: false, commentsCount: 0, views: 0, createdAt: 'now' }) };
                }
                return { ok: false, status: 422, json: async () => ({ detail: [{ loc: ['body', 'title'], msg: 'String should have at most 100 characters' }] }) };
            },
            'POST /api/forum/posts/p1/like': async () => {
                await likePending.promise;
                return { ok: true, status: 200, json: async () => ({ isLiked: true, likes: 2 }) };
            },
            'POST /api/forum/posts/p1/comments': async () => {
                if (replyMode === 'fail-422') {
                    return { ok: false, status: 422, json: async () => ({ detail: [{ loc: ['body', 'content'], msg: 'String should have at most 2000 characters' }] }) };
                }
                return { ok: true, status: 200, json: async () => ({ id: 'c2' }) };
            },
            'PATCH /api/forum/posts/p1': async (init) => {
                const body = JSON.parse(init.body);
                if (body.title !== undefined) {
                    if (titleMode === 'fail-403') {
                        return { ok: false, status: 403, json: async () => ({ detail: { code: 'account_frozen', message: 'Account is scheduled for deletion' } }) };
                    }
                    return { ok: true, status: 200, json: async () => ({ id: 'p1', title: body.title, category: 'discussions', author: 'alice' }) };
                }
                return { ok: true, status: 200, json: async () => ({ id: 'p1', title: 'Original', category: body.category, author: 'alice' }) };
            },
        },
    }, async ({ useForumActions, en, root, requests }) => {
        const post1 = { id: 'p1', title: 'Original', content: 'Body', category: 'discussions', author: 'alice', likes: 1, isLiked: false, commentsCount: 0, views: 0, createdAt: 'now' };
        let latestActions = null;
        let currentPosts = [post1];
        let currentSelected = post1;

        function Harness() {
            const [posts, setPosts] = React.useState([post1]);
            const [selectedPost, setSelectedPost] = React.useState(post1);
            const [youtubeVideos, setYoutubeVideos] = React.useState([]);
            currentPosts = posts;
            currentSelected = selectedPost;
            const actions = useForumActions({
                data: {
                    posts, setPosts, totalPosts: posts.length, isLoading: false,
                    postPage: 1, setPostPage: () => {}, postPageSize: 10,
                    selectedPost, setSelectedPost,
                    comments: [], totalComments: 0, commentPage: 1, setCommentPage: () => {}, commentPageSize: 20,
                    youtubeVideos, setYoutubeVideos,
                    fetchPostDetails: async () => {},
                    fetchComments: async () => {},
                },
                current: en,
                currentUser: { id: 'u1', username: 'alice', is_admin: false, is_pro: false, terms_agreed: true },
                activeCategory: 'discussions',
                navigate: () => {},
            });
            latestActions = actions;
            return React.createElement('div', { id: 'toast' }, actions.toastMessage);
        }

        await React.act(async () => root.render(React.createElement(Harness)));

        // 1) In-flight guard on create post + cross-category filtering (creating showcase while on discussions does not pollute discussions list)
        await React.act(async () => {
            latestActions.setNewTitle('My Showcase');
            latestActions.setNewCategory('showcase');
            latestActions.setNewContent('![img](https://cdn.entropydrop.com/forum/a.png)');
        });
        const fakeEvent = { preventDefault() {}, stopPropagation() {} };
        let pA, pB;
        await React.act(async () => {
            pA = latestActions.handleCreatePost(fakeEvent);
            pB = latestActions.handleCreatePost(fakeEvent);
        });
        assert.equal(requests.filter(r => r.url === '/api/forum/posts').length, 1, 'duplicate submit blocked while create post is in flight');
        await React.act(async () => {
            createPending.resolve();
            await Promise.all([pA, pB]);
        });
        assert.equal(currentPosts.some(p => p.id === 'post-new'), false, 'showcase post must not be prepended to discussions list');

        // 2) In-flight guard on like
        let l1, l2;
        await React.act(async () => {
            l1 = latestActions.handleLikePost('p1', fakeEvent);
            l2 = latestActions.handleLikePost('p1', fakeEvent);
        });
        assert.equal(requests.filter(r => r.url === '/api/forum/posts/p1/like').length, 1, 'duplicate like blocked while in flight');
        await React.act(async () => {
            likePending.resolve();
            await Promise.all([l1, l2]);
        });
        assert.equal(currentSelected.likes, 2);

        // 3) Structured 422 array detail normalizes to string and returns false on reply
        let replyOk;
        await React.act(async () => { replyOk = await latestActions.handleCommentReply('c1', 'hello'); });
        assert.equal(replyOk, false);
        assert.equal(typeof latestActions.toastMessage, 'string');
        assert.ok(latestActions.toastMessage.includes('content: String should have at most 2000 characters'));

        replyMode = 'ok';
        await React.act(async () => { replyOk = await latestActions.handleCommentReply('c1', 'hello'); });
        assert.equal(replyOk, true);

        // 4) Structured 403 object detail normalizes to string and returns false on title update
        let titleOk;
        await React.act(async () => { titleOk = await latestActions.handleUpdatePostTitle('p1', 'New Title'); });
        assert.equal(titleOk, false);
        assert.equal(latestActions.toastMessage, 'Account is scheduled for deletion');

        titleMode = 'ok';
        await React.act(async () => { titleOk = await latestActions.handleUpdatePostTitle('p1', 'New Title'); });
        assert.equal(titleOk, true);

        // 5) Moving post to showcase removes it from discussions list
        await React.act(async () => { await latestActions.handleUpdatePostCategory('p1', 'showcase'); });
        assert.equal(currentPosts.some(p => p.id === 'p1'), false, 'moved post removed from old activeCategory list');
    });
});

test('FE-STU-17 & CONTRACT-3: CommentNode, PostDetailView, and CreatePostForm preserve drafts on error and enforce backend maxLength', async () => {
    await setupForum({}, async ({ CommentNode, PostDetailView, CreatePostForm, en, root, dom }) => {
        const setInputValue = (el, val) => {
            Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set.call(el, val);
            el.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
        };

        // 1) CreatePostForm title input enforces maxLength=100
        await React.act(async () => root.render(React.createElement(CreatePostForm, {
            current: en,
            handleCreatePost: e => e.preventDefault(),
            newTitle: '', setNewTitle: () => {},
            newCategory: 'discussions', setNewCategory: () => {},
            newBodyType: 'Other/Unknown', setNewBodyType: () => {},
            newMultiColorType: 'Other/Unknown', setNewMultiColorType: () => {},
            newContent: '', setNewContent: () => {},
            setIsCreateFormOpen: () => {},
        })));
        const titleInput = document.querySelector('input[type="text"]');
        assert.equal(titleInput.maxLength, 100, 'CreatePostForm title input enforces maxLength=100');

        // 2) CommentNode preserves reply input and stays open on failure, clears/closes only on success
        let replyResult = false;
        const comment = { id: 'c1', author: 'bob', content: 'Nice!', createdAt: 'now', replies: [] };
        await React.act(async () => root.render(React.createElement(CommentNode, {
            comment, current: en, onReply: async () => replyResult,
        })));
        const openReplyBtn = Array.from(document.querySelectorAll('button')).find(b => b.textContent.includes('Reply'));
        await React.act(async () => openReplyBtn.click());
        const replyInput = document.querySelector('input[placeholder="Write a reply..."]');
        assert.equal(replyInput.maxLength, 2000, 'CommentNode reply input enforces maxLength=2000');
        await React.act(async () => setInputValue(replyInput, 'Keep my reply on failure'));
        await React.act(async () => {
            replyInput.closest('form').dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));
        });
        assert.ok(document.querySelector('input[placeholder="Write a reply..."]'), 'reply form stays open on failure');
        assert.equal(document.querySelector('input[placeholder="Write a reply..."]').value, 'Keep my reply on failure');

        replyResult = true;
        await React.act(async () => {
            document.querySelector('input[placeholder="Write a reply..."]').closest('form').dispatchEvent(new dom.window.Event('submit', { bubbles: true, cancelable: true }));
        });
        assert.equal(document.querySelector('input[placeholder="Write a reply..."]'), null, 'reply form closes on success');
        await React.act(async () => root.render(React.createElement(CommentNode, {
            comment: { ...comment, canReply: false }, current: en, onReply: async () => false,
        })));
        assert.ok(document.body.textContent.includes('Nice!'));
        assert.ok(document.body.textContent.includes(en.figureForum.replyLimit));
        assert.ok(!Array.from(document.querySelectorAll('button')).some(b => b.textContent.includes('Reply')),
            'comments at the depth limit stay visible without a reply button');

        // 3) PostDetailView enforces maxLength=2000 on comment input and keeps title editor open on failure
        let titleResult = false;
        const post = { id: 'p1', title: 'Hello', content: 'World', category: 'discussions', author: 'alice', likes: 0, isLiked: false, commentsCount: 0, views: 0, createdAt: 'now' };
        await React.act(async () => root.render(React.createElement(PostDetailView, {
            selectedPost: post, activeCategory: 'discussions',
            commentText: '', setCommentText: () => {},
            handleAddComment: e => e.preventDefault(),
            comments: [], commentPage: 1, setCommentPage: () => {}, totalComments: 0, commentPageSize: 20,
            handleLikePost: () => {},
            handleCommentReply: async () => true,
            current: en,
            currentUser: { id: 'u1', username: 'alice', is_admin: false, is_pro: false, terms_agreed: true },
            handleDeletePost: () => {},
            handleUpdatePostCategory: async () => true,
            handleUpdatePostTitle: async () => titleResult,
        })));
        const rootCommentInput = document.querySelector(`input[placeholder="${en.figureForum.writeComment}"]`);
        assert.equal(rootCommentInput.maxLength, 2000, 'PostDetailView root comment input enforces maxLength=2000');

        await React.act(async () => document.querySelector('button[title="Edit Title"]').click());
        const editTitleInput = document.querySelector('input[maxlength="100"]');
        await React.act(async () => setInputValue(editTitleInput, 'Edited Title'));
        await React.act(async () => document.querySelector(`button[title="${en.modal.confirm}"]`).click());
        assert.ok(document.querySelector('input[maxlength="100"]'), 'title edit mode stays open on failure');
        assert.equal(document.querySelector('input[maxlength="100"]').value, 'Edited Title');

        titleResult = true;
        await React.act(async () => document.querySelector(`button[title="${en.modal.confirm}"]`).click());
        assert.equal(document.querySelector('input[maxlength="100"]'), null, 'title edit mode closes on success');
    });
});
