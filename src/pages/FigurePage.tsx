import { useCurrentUser } from '../hooks/useCurrentUser'
import { useForumData } from './figure/useForumData'
import { useForumActions } from './figure/useForumActions'
import { LoadingPlaceholder } from '../components/LoadingPlaceholder'
import { PageContainer } from '../components/PageContainer';
import { Footer } from '../components/Footer';
import { Icon } from '@iconify/react'
import { useState, lazy, Suspense } from 'react'
import { createPortal } from 'react-dom'
import { useSearchParams, useParams, useNavigate } from 'react-router-dom'
import type { LangData } from '../constants/lang'
import { GenerationSignIn } from './GenerationSignIn'

// Split out components, types and helpers
import { FigureHeader } from './figure/FigureHeader'
import { PostItemDiscussions } from './figure/PostItemDiscussions'
import { PostItemShowcase } from './figure/PostItemShowcase'
import { VideoList } from './figure/VideoList'

const PostDetailView = lazy(() => import('./figure/PostDetailView').then(module => ({ default: module.PostDetailView })))
const CreatePostForm = lazy(() => import('./figure/CreatePostForm').then(module => ({ default: module.CreatePostForm })))
const AddVideoForm = lazy(() => import('./figure/AddVideoForm').then(module => ({ default: module.AddVideoForm })))

interface FigurePageProps {
    current: LangData
}

function DiscussionSkeleton() {
    return (
        <div className="bg-black/30 border border-white/10 p-4 sm:p-5 flex justify-between items-start animate-pulse">
            <div className="flex-1 flex flex-col min-w-0">
                <div className="flex items-center gap-2 mb-2">
                    <div className="w-3.5 h-3.5 bg-white/5 border border-white/10" />
                    <div className="w-20 h-2.5 bg-white/5" />
                    <span className="text-white/10">•</span>
                    <div className="w-12 h-2.5 bg-white/5" />
                </div>
                <div className="w-2/3 h-4 bg-white/10 mt-1" />
                <div className="w-full h-3 bg-white/5 mt-2.5" />
                <div className="w-4/5 h-3 bg-white/5 mt-1.5" />
                <div className="flex gap-4 mt-4 border-t border-white/5 pt-3">
                    <div className="w-8 h-3 bg-white/5" />
                    <div className="w-8 h-3 bg-white/5" />
                    <div className="w-8 h-3 bg-white/5" />
                </div>
            </div>
            <div className="w-20 h-20 bg-white/5 border border-white/10 shrink-0 ml-4 hidden sm:block" />
        </div>
    )
}

function ShowcaseSkeleton() {
    return (
        <div className="bg-black/30 border border-white/10 flex flex-col animate-pulse">
            <div className="w-full aspect-square bg-white/5 border-b border-white/5" />
            <div className="p-4 flex flex-col gap-3">
                <div className="flex justify-between items-center mb-1">
                    <div className="flex items-center gap-1.5">
                        <div className="w-4 h-4 bg-white/5 border border-white/10" />
                        <div className="w-16 h-2.5 bg-white/5" />
                    </div>
                    <div className="w-10 h-2.5 bg-white/5" />
                </div>
                <div className="w-3/4 h-4 bg-white/10" />
                <div className="w-full h-3 bg-white/5 mt-1" />
                <div className="w-5/6 h-3 bg-white/5" />
                <div className="flex justify-between items-center border-t border-white/5 pt-3 mt-1">
                    <div className="flex gap-3">
                        <div className="w-8 h-3 bg-white/5" />
                        <div className="w-8 h-3 bg-white/5" />
                    </div>
                </div>
            </div>
        </div>
    )
}

export function FigurePage({ current }: FigurePageProps) {
    const [searchParams] = useSearchParams()
    const { category } = useParams<{ category?: string }>()
    const navigate = useNavigate()
    const activeCategory = category || 'discussions'
    const [searchQuery, setSearchQuery] = useState('')
    const [searchInput, setSearchInput] = useState('')
    const [sortBy, setSortBy] = useState<'latest' | 'popular'>('latest')
    const { user: currentUser } = useCurrentUser()
    const data = useForumData(activeCategory, searchQuery, sortBy, searchParams.get('postId'))
    const { posts, totalPosts, isLoading, postPage, setPostPage, postPageSize, selectedPost,
        comments, totalComments, commentPage, setCommentPage, commentPageSize, youtubeVideos } = data
    const {
        isCreateFormOpen, setIsCreateFormOpen, isAddVideoFormOpen, setIsAddVideoFormOpen,
        isGuestAuthPromptOpen, setIsGuestAuthPromptOpen,
        newVideoUrl, setNewVideoUrl, newTitle, setNewTitle, newContent, setNewContent,
        newCategory, setNewCategory, newBodyType, setNewBodyType, newMultiColorType, setNewMultiColorType,
        commentText, setCommentText, toastMessage,
        handleCreateVideo, handleDeleteVideo, handleDeletePost, handleUpdatePostCategory, handleUpdatePostTitle,
        handleLikePost, handleAddComment, handleCommentReply, handleCreatePost,
    } = useForumActions({ data, current, currentUser, activeCategory, navigate })

    const forumView = selectedPost
        ? `post-${selectedPost.id}`
        : isCreateFormOpen || isAddVideoFormOpen ? 'create' : `page-${postPage}`

    return (
        <PageContainer
            // On mobile, the header, forum content, pagination and footer share the card's scroll area.
            className="relative max-lg:*:flex-none"
            scrollKey={`${activeCategory}-${forumView}`}
        >
            <title>{`${activeCategory === 'showcase' ? current.nav.showcase : activeCategory === 'videos' ? current.nav.videos : current.nav.discussions} | ${current.title}`}</title>
            {/* The card's backdrop filter would make fixed notifications scroll with the posts. */}
            {toastMessage && createPortal(
                <div role="status" aria-live="polite" className={`fixed top-44 sm:top-52 lg:top-56 left-1/2 transform -translate-x-1/2 bg-[#3c8527] border border-white/20 px-4 py-2 text-xs text-white shadow-2xl z-[100] animate-in fade-in slide-in-from-top-4 duration-300 ${current.fontClass}`}>
                    {toastMessage}
                </div>,
                document.body
            )}

            {/* Forum Header Banner */}
            <FigureHeader
                activeCategory={activeCategory}
                selectedPost={selectedPost}
                isCreateFormOpen={isCreateFormOpen}
                currentUser={currentUser}
                searchInput={searchInput}
                setSearchInput={setSearchInput}
                setSearchQuery={setSearchQuery}
                sortBy={sortBy}
                setSortBy={setSortBy}
                onCreatePost={() => {
                    if (activeCategory === 'discussions' || activeCategory === 'showcase') {
                        setNewCategory(activeCategory)
                    }
                    setIsCreateFormOpen(true)
                }}
                setIsAddVideoFormOpen={setIsAddVideoFormOpen}
                current={current}
            />

            {/* Inline Guest Sign-In Prompt for guarded interactions (e.g. Like) */}
            {isGuestAuthPromptOpen && !currentUser && !isCreateFormOpen && (
                <div
                    data-guest-auth-prompt="action"
                    className="shrink-0 flex flex-col sm:flex-row sm:items-center justify-between gap-3 border border-[#3c8527]/50 bg-black/55 px-4 py-3 animate-in fade-in duration-200"
                >
                    <div className="flex items-center gap-3 min-w-0">
                        <div className="grid size-9 shrink-0 place-items-center border border-white/15 bg-white/5">
                            <Icon icon="pixelarticons:lock" aria-hidden="true" className="text-base text-[#a6df7a]" />
                        </div>
                        <p className={`m-0 text-xs font-bold text-white ${current.fontClass}`}>
                            {current.common.authRequired}
                        </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 sm:justify-end shrink-0">
                        <div className="flex flex-col items-start sm:items-end gap-1">
                            <GenerationSignIn current={current} />
                        </div>
                        <button
                            type="button"
                            aria-label={current.figureForum.cancel}
                            onClick={() => setIsGuestAuthPromptOpen(false)}
                            className="grid size-9 place-items-center border border-white/10 bg-white/5 text-white/60 hover:bg-white/10 hover:text-white transition-colors cursor-pointer shrink-0"
                        >
                            <Icon icon="pixelarticons:close" aria-hidden="true" className="text-sm" />
                        </button>
                    </div>
                </div>
            )}

            <Suspense fallback={<LoadingPlaceholder current={current} />} >
            {selectedPost ? (
                <PostDetailView
                    selectedPost={selectedPost}
                    activeCategory={activeCategory}
                    commentText={commentText}
                    setCommentText={setCommentText}
                    handleAddComment={handleAddComment}
                    comments={comments}
                    commentPage={commentPage}
                    setCommentPage={setCommentPage}
                    totalComments={totalComments}
                    commentPageSize={commentPageSize}
                    handleLikePost={handleLikePost}
                    handleCommentReply={handleCommentReply}
                    current={current}
                    currentUser={currentUser}
                    handleDeletePost={handleDeletePost}
                    handleUpdatePostCategory={handleUpdatePostCategory}
                    handleUpdatePostTitle={handleUpdatePostTitle}
                />
            ) : isCreateFormOpen ? (
                currentUser ? (
                    <CreatePostForm
                        current={current}
                        currentUser={currentUser}
                        handleCreatePost={handleCreatePost}
                        newTitle={newTitle}
                        setNewTitle={setNewTitle}
                        newCategory={newCategory}
                        setNewCategory={setNewCategory}
                        newBodyType={newBodyType}
                        setNewBodyType={setNewBodyType}
                        newMultiColorType={newMultiColorType}
                        setNewMultiColorType={setNewMultiColorType}
                        newContent={newContent}
                        setNewContent={setNewContent}
                        setIsCreateFormOpen={setIsCreateFormOpen}
                    />
                ) : (
                    <div className="flex-1 overflow-y-auto custom-scrollbar pr-2 pb-16 min-h-0 animate-in fade-in duration-300 flex flex-col gap-6">
                        <div>
                            <button
                                type="button"
                                onClick={() => setIsCreateFormOpen(false)}
                                className={`flex min-h-10 items-center gap-2 text-xs text-white/60 hover:text-white transition-colors bg-white/5 border border-white/10 px-3 py-1.5 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#a6df7a] ${current.fontClass}`}
                            >
                                <Icon icon="pixelarticons:arrow-left" aria-hidden="true" />
                                <span>{current.figureForum.backToForum}</span>
                            </button>
                        </div>
                        <div
                            data-guest-auth-prompt="create-post"
                            className="mx-auto flex w-full max-w-md flex-col items-center gap-4 border border-white/15 bg-black/40 p-6 sm:p-8 text-center"
                        >
                            <div className="grid size-12 place-items-center border border-white/15 bg-white/5">
                                <Icon icon="pixelarticons:lock" aria-hidden="true" className="text-2xl text-[#a6df7a]" />
                            </div>
                            <div className="flex flex-col gap-1.5">
                                <h2 className={`m-0 text-base sm:text-lg font-bold text-white ${current.fontClass}`}>
                                    {current.figureForum.publishPost}
                                </h2>
                                <p className={`m-0 text-xs leading-relaxed text-white/65 ${current.fontClass}`}>
                                    {current.common.authRequired}
                                </p>
                            </div>
                            <div className="flex w-full flex-col items-center gap-2 pt-1">
                                <GenerationSignIn current={current} />
                            </div>
                        </div>
                    </div>
                )
            ) : isAddVideoFormOpen && currentUser?.is_admin ? (
                <AddVideoForm
                    current={current}
                    handleCreateVideo={handleCreateVideo}
                    newVideoUrl={newVideoUrl}
                    setNewVideoUrl={setNewVideoUrl}
                    setIsAddVideoFormOpen={setIsAddVideoFormOpen}
                />
            ) : (
                <>
                    {/* Main Content View Switcher */}
                    <div className="lg:flex-1 lg:min-h-0 lg:overflow-y-auto lg:pr-2 custom-scrollbar">
                        {/* Category 1: Discussions */}
                        {activeCategory === 'discussions' && (
                            <div className="flex flex-col gap-4 animate-in fade-in duration-300">
                                {isLoading ? (
                                    Array.from({ length: 5 }).map((_, i) => (
                                        <DiscussionSkeleton key={i} />
                                    ))
                                ) : posts.length === 0 ? (
                                    <div className={`text-center text-white/40 py-32 ${current.fontClass}`}>
                                        {current.figureForum.noDiscussions}
                                    </div>
                                ) : (
                                    posts.map(post => (
                                        <PostItemDiscussions
                                            key={post.id}
                                            post={post}
                                            onSelect={() => navigate(`/figure/${activeCategory}?postId=${post.id}`)}
                                            handleLikePost={handleLikePost}
                                            current={current}
                                        />
                                    ))
                                )}
                            </div>
                        )}

                        {/* Category 2: Showcase */}
                        {activeCategory === 'showcase' && (
                            <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 animate-in fade-in duration-300">
                                {isLoading ? (
                                    Array.from({ length: 6 }).map((_, i) => (
                                        <ShowcaseSkeleton key={i} />
                                    ))
                                ) : posts.length === 0 ? (
                                    <div className={`text-center text-white/40 py-32 ${current.fontClass}`}>
                                        {current.figureForum.noShowcases}
                                    </div>
                                ) : (
                                    posts.map(post => (
                                        <PostItemShowcase
                                            key={post.id}
                                            post={post}
                                            onSelect={() => navigate(`/figure/${activeCategory}?postId=${post.id}`)}
                                            handleLikePost={handleLikePost}
                                            current={current}
                                        />
                                    ))
                                )}
                            </div>
                        )}

                        {/* Category 3: Videos */}
                        {activeCategory === 'videos' && (
                            <VideoList
                                youtubeVideos={youtubeVideos}
                                currentUser={currentUser}
                                handleDeleteVideo={handleDeleteVideo}
                                current={current}
                            />
                        )}
                    </div>

                    {/* Pagination for posts */}
                    {(activeCategory === 'discussions' || activeCategory === 'showcase') && totalPosts > postPageSize && (
                        <div className="flex justify-center items-center gap-4 py-3.5 border-t border-white/5 font-pixel-hans text-xs text-white shrink-0 mt-3">
                            <button
                                onClick={() => setPostPage(p => Math.max(1, p - 1))}
                                disabled={postPage === 1}
                                className="px-2.5 py-1 bg-white/5 hover:bg-white/10 disabled:opacity-30 disabled:pointer-events-none border border-white/10 cursor-pointer text-white/80 hover:text-white transition-colors"
                            >
                                &lt;&lt;
                            </button>
                            <span className="select-none">
                                {current.figureForum.forumPageLabel.replace('{page}', String(postPage)).replace('{total}', String(Math.ceil(totalPosts / postPageSize)))}
                            </span>
                            <button
                                onClick={() => setPostPage(p => Math.min(Math.ceil(totalPosts / postPageSize), p + 1))}
                                disabled={postPage >= Math.ceil(totalPosts / postPageSize)}
                                className="px-2.5 py-1 bg-white/5 hover:bg-white/10 disabled:opacity-30 disabled:pointer-events-none border border-white/10 cursor-pointer text-white/80 hover:text-white transition-colors"
                            >
                                &gt;&gt;
                            </button>
                        </div>
                    )}
                </>
            )}
            </Suspense>

            <div className="shrink-0">
                <Footer current={current} />
            </div>
        </PageContainer>
    )
}
