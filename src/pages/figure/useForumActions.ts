import { useEffect, useRef, useState } from 'react'
import type { NavigateFunction } from 'react-router-dom'
import { apiFetch, apiResponseJson } from '../../utils/api'
import { extractApiErrorMessage } from '../../utils/apiError'
import type { LangData } from '../../constants/lang'
import type { CurrentUser } from '../../hooks/useCurrentUser'
import { extractFirstImageUrl } from './helpers'
import type { ForumData } from './useForumData'

export function useForumActions({ data, current, currentUser, activeCategory, navigate }: {
    data: ForumData; current: LangData; currentUser: CurrentUser | null; activeCategory: string; navigate: NavigateFunction
}) {
    const { setYoutubeVideos, setPosts, selectedPost, setSelectedPost, fetchPostDetails, fetchComments, commentPage } = data
    const [createForm, setCreateForm] = useState({ category: activeCategory, open: false })
    const isCreateFormOpen = createForm.category === activeCategory && createForm.open
    const setIsCreateFormOpen = (open: boolean) => setCreateForm({ category: activeCategory, open })
    // Video form states
    const [isAddVideoFormOpen, setIsAddVideoFormOpen] = useState(false)
    const [newVideoUrl, setNewVideoUrl] = useState('')

    const [newTitle, setNewTitle] = useState('')
    const [newContent, setNewContent] = useState('')
    const [newCategory, setNewCategory] = useState<'discussions' | 'showcase'>('discussions')
    const [newBodyType, setNewBodyType] = useState('Other/Unknown')
    const [newMultiColorType, setNewMultiColorType] = useState('Other/Unknown')

    // Comment input state
    const [commentText, setCommentText] = useState('')
    const commentRequest = useRef<AbortController | null>(null)
    const createPostInFlight = useRef(false)
    const createVideoInFlight = useRef(false)
    const deleteVideoInFlight = useRef<Set<string>>(new Set())
    const deletePostInFlight = useRef<Set<string>>(new Set())
    const updateCategoryInFlight = useRef(false)
    const updateTitleInFlight = useRef(false)
    const likeInFlight = useRef<Set<string>>(new Set())
    const replyInFlight = useRef<Set<string>>(new Set())
    const selectedPostIdRef = useRef<string | null>(selectedPost?.id ?? null)
    const activeCategoryRef = useRef(activeCategory)
    useEffect(() => {
        selectedPostIdRef.current = selectedPost?.id ?? null
        activeCategoryRef.current = activeCategory
    }, [selectedPost?.id, activeCategory])
    useEffect(() => {
        setCommentText('')
        return () => {
            commentRequest.current?.abort()
            commentRequest.current = null
        }
    }, [selectedPost?.id])

    // Feedback/Toast state
    const [toastMessage, setToastMessage] = useState<string | null>(null)
    const [isGuestAuthPromptOpen, setIsGuestAuthPromptOpen] = useState(false)

    useEffect(() => {
        if (currentUser) {
            setIsGuestAuthPromptOpen(false)
        }
    }, [currentUser])

    const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
    useEffect(() => () => { if (toastTimer.current) clearTimeout(toastTimer.current) }, [])

    // Toast helper
    const triggerToast = (msg: string) => {
        setToastMessage(msg)
        if (toastTimer.current) clearTimeout(toastTimer.current)
        toastTimer.current = setTimeout(() => setToastMessage(null), 3000)
    }

    const requireSignedIn = (): boolean => {
        if (currentUser) return true
        triggerToast(current.common.authRequired)
        setIsGuestAuthPromptOpen(true)
        return false
    }

    const requireAdmin = (): boolean => {
        if (currentUser?.is_admin) return true
        triggerToast(current.common.authRequired)
        if (!currentUser) setIsGuestAuthPromptOpen(true)
        return false
    }

    const handleCreateVideo = async (e: React.FormEvent) => {
        e.preventDefault()
        if (!requireAdmin()) return
        if (!newVideoUrl.trim() || createVideoInFlight.current) return
        createVideoInFlight.current = true

        try {
            const res = await apiFetch('/api/forum/videos', {
                method: 'POST',
                body: JSON.stringify({
                    youtube_url: newVideoUrl.trim()
                })
            })

            if (res.ok) {
                const createdVideo = await apiResponseJson(res)
                setYoutubeVideos(prev => [createdVideo, ...prev])
                setIsAddVideoFormOpen(false)
                setNewVideoUrl('')
                triggerToast('Video added successfully!')
            } else {
                const err = await apiResponseJson(res).catch(() => null)
                triggerToast(extractApiErrorMessage(err?.detail, 'Failed to add video'))
            }
        } catch (err) {
            console.error(err)
            triggerToast('Network error, please try again')
        } finally {
            createVideoInFlight.current = false
        }
    }

    const handleDeleteVideo = async (videoId: string) => {
        if (!requireAdmin()) return
        if (deleteVideoInFlight.current.has(videoId)) return
        if (!confirm(current.figureForum.confirmDeleteVideo)) return
        deleteVideoInFlight.current.add(videoId)

        try {
            const res = await apiFetch(`/api/forum/videos/${encodeURIComponent(videoId)}`, {
                method: 'DELETE'
            })

            if (res.ok) {
                setYoutubeVideos(prev => prev.filter(v => v.id !== videoId))
                triggerToast('Video deleted successfully!')
            } else {
                const err = await apiResponseJson(res).catch(() => null)
                triggerToast(extractApiErrorMessage(err?.detail, 'Failed to delete video'))
            }
        } catch (err) {
            console.error(err)
            triggerToast('Network error, please try again')
        } finally {
            deleteVideoInFlight.current.delete(videoId)
        }
    }

    const handleDeletePost = async (postId: string) => {
        if (!requireSignedIn()) return
        if (deletePostInFlight.current.has(postId)) return
        if (!confirm(current.figureForum.confirmDeletePost)) return
        deletePostInFlight.current.add(postId)

        try {
            const res = await apiFetch(`/api/forum/posts/${encodeURIComponent(postId)}`, {
                method: 'DELETE'
            })

            if (res.ok) {
                setPosts(prev => prev.filter(p => p.id !== postId))
                triggerToast('Post deleted successfully!')
                navigate(`/figure/${activeCategoryRef.current}`)
            } else {
                const err = await apiResponseJson(res).catch(() => null)
                triggerToast(extractApiErrorMessage(err?.detail, 'Failed to delete post'))
            }
        } catch (err) {
            console.error(err)
            triggerToast('Network error, please try again')
        } finally {
            deletePostInFlight.current.delete(postId)
        }
    }

    const handleUpdatePostCategory = async (postId: string, newCat: 'discussions' | 'showcase'): Promise<boolean> => {
        if (!requireSignedIn()) return false
        if (updateCategoryInFlight.current) return false
        updateCategoryInFlight.current = true
        try {
            const res = await apiFetch(`/api/forum/posts/${encodeURIComponent(postId)}`, {
                method: 'PATCH',
                body: JSON.stringify({ category: newCat })
            })

            if (res.ok) {
                const updatedPost = await apiResponseJson(res)
                if (selectedPostIdRef.current === postId) {
                    setSelectedPost(updatedPost)
                }
                setPosts(prev => {
                    if (updatedPost.category !== activeCategoryRef.current) {
                        return prev.filter(p => p.id !== postId)
                    }
                    const exists = prev.some(p => p.id === postId)
                    return exists ? prev.map(p => p.id === postId ? updatedPost : p) : [updatedPost, ...prev]
                })
                triggerToast('Post category updated successfully!')
                return true
            } else {
                const err = await apiResponseJson(res).catch(() => null)
                triggerToast(extractApiErrorMessage(err?.detail, 'Failed to update category'))
                return false
            }
        } catch (err) {
            console.error(err)
            triggerToast('Network error, please try again')
            return false
        } finally {
            updateCategoryInFlight.current = false
        }
    }

    const handleUpdatePostTitle = async (postId: string, title: string): Promise<boolean> => {
        if (!requireSignedIn()) return false
        if (!title.trim() || updateTitleInFlight.current) return false
        updateTitleInFlight.current = true
        try {
            const res = await apiFetch(`/api/forum/posts/${encodeURIComponent(postId)}`, {
                method: 'PATCH',
                body: JSON.stringify({ title: title.trim() })
            })

            if (res.ok) {
                const updatedPost = await apiResponseJson(res)
                if (selectedPostIdRef.current === postId) {
                    setSelectedPost(updatedPost)
                }
                setPosts(prev => prev.map(p => p.id === postId ? updatedPost : p))
                triggerToast('Post title updated successfully!')
                return true
            } else {
                const err = await apiResponseJson(res).catch(() => null)
                triggerToast(extractApiErrorMessage(err?.detail, 'Failed to update title'))
                return false
            }
        } catch (err) {
            console.error(err)
            triggerToast('Network error, please try again')
            return false
        } finally {
            updateTitleInFlight.current = false
        }
    }

    // Like handler
    const handleLikePost = async (postId: string, e: React.MouseEvent) => {
        e.stopPropagation()
        if (!requireSignedIn()) return
        if (likeInFlight.current.has(postId)) return
        likeInFlight.current.add(postId)

        try {
            const res = await apiFetch(`/api/forum/posts/${encodeURIComponent(postId)}/like`, {
                method: 'POST'
            })
            if (res.ok) {
                const { isLiked, likes } = await apiResponseJson(res)
                setPosts(prev => prev.map(p => {
                    if (p.id === postId) {
                        return { ...p, isLiked, likes }
                    }
                    return p
                }))
                setSelectedPost(prev => prev?.id === postId ? { ...prev, isLiked, likes } : prev)
            } else {
                const err = await apiResponseJson(res).catch(() => null)
                triggerToast(extractApiErrorMessage(err?.detail, 'Failed to update like'))
            }
        } catch (err) {
            console.error("Failed to like post", err)
        } finally {
            likeInFlight.current.delete(postId)
        }
    }

    // Add comment handler
    const handleAddComment = async (e: React.FormEvent) => {
        e.preventDefault()
        if (!requireSignedIn()) return
        if (!commentText.trim()) return

        if (selectedPost && !commentRequest.current) {
            const postId = selectedPost.id
            const submittedText = commentText
            const controller = new AbortController()
            commentRequest.current = controller
            try {
                const res = await apiFetch(`/api/forum/posts/${encodeURIComponent(postId)}/comments`, {
                    signal: controller.signal,
                    method: 'POST',
                    body: JSON.stringify({
                        content: submittedText.trim()
                    })
                })
                if (res.ok) {
                    await fetchPostDetails(postId)
                    if (controller.signal.aborted) return
                    fetchComments(postId, commentPage)
                    setCommentText(text => text === submittedText ? '' : text)
                    triggerToast('Comment posted successfully!')
                } else {
                    const err = await apiResponseJson(res).catch(() => null)
                    triggerToast(extractApiErrorMessage(err?.detail, 'Failed to post comment'))
                }
            } catch (err) {
                if (controller.signal.aborted) return
                console.error(err)
                triggerToast('Network error')
            } finally {
                if (commentRequest.current === controller) commentRequest.current = null
            }
        }
    }

    // Add nested comment reply handler
    const handleCommentReply = async (parentCommentId: string, replyText: string): Promise<boolean> => {
        if (!requireSignedIn()) return false
        if (!replyText.trim()) return false

        if (!selectedPost || replyInFlight.current.has(parentCommentId)) return false
        const postId = selectedPost.id
        replyInFlight.current.add(parentCommentId)
        try {
            const res = await apiFetch(`/api/forum/posts/${encodeURIComponent(postId)}/comments`, {
                method: 'POST',
                body: JSON.stringify({
                    content: replyText.trim(),
                    parent_id: parentCommentId
                })
            })
            if (res.ok) {
                if (selectedPostIdRef.current === postId) {
                    await fetchPostDetails(postId)
                    if (selectedPostIdRef.current === postId) {
                        fetchComments(postId, commentPage)
                    }
                }
                triggerToast('Reply posted successfully!')
                return true
            } else {
                const err = await apiResponseJson(res).catch(() => null)
                triggerToast(extractApiErrorMessage(err?.detail, 'Failed to reply'))
                return false
            }
        } catch (err) {
            console.error(err)
            triggerToast('Network error')
            return false
        } finally {
            replyInFlight.current.delete(parentCommentId)
        }
    }

    // Create post handler
    const handleCreatePost = async (e: React.FormEvent) => {
        e.preventDefault()
        if (!requireSignedIn()) return
        if (createPostInFlight.current) return
        if (!newTitle.trim() || !newContent.trim()) {
            triggerToast('Title and content are required!')
            return
        }

        const parsedImage = extractFirstImageUrl(newContent)
        if (newCategory === 'showcase' && !parsedImage) {
            triggerToast(current.figureForum.showcaseImgWarning)
            return
        }

        createPostInFlight.current = true
        try {
            const res = await apiFetch('/api/forum/posts', {
                method: 'POST',
                body: JSON.stringify({
                    title: newTitle.trim(),
                    content: newContent.trim(),
                    category: newCategory,
                    body_type: newBodyType,
                    multi_color_type: newMultiColorType,
                    image: parsedImage
                })
            })

            if (res.ok) {
                const createdPost = await apiResponseJson(res)
                if (createdPost.category === activeCategoryRef.current) {
                    setPosts(prev => [createdPost, ...prev])
                }
                setIsCreateFormOpen(false)
                // Reset form
                setNewTitle('')
                setNewContent('')
                setNewCategory('discussions')
                setNewBodyType('Other/Unknown')
                setNewMultiColorType('Other/Unknown')

                triggerToast('Post published successfully!')
            } else {
                const err = await apiResponseJson(res).catch(() => null)
                triggerToast(extractApiErrorMessage(err?.detail, 'Failed to publish post'))
            }
        } catch (err) {
            console.error(err)
            triggerToast('Network error, please try again')
        } finally {
            createPostInFlight.current = false
        }
    }



    return {
        isCreateFormOpen, setIsCreateFormOpen, isAddVideoFormOpen, setIsAddVideoFormOpen,
        isGuestAuthPromptOpen: !currentUser && isGuestAuthPromptOpen, setIsGuestAuthPromptOpen,
        newVideoUrl, setNewVideoUrl, newTitle, setNewTitle, newContent, setNewContent,
        newCategory, setNewCategory, newBodyType, setNewBodyType, newMultiColorType, setNewMultiColorType,
        commentText, setCommentText, toastMessage,
        handleCreateVideo, handleDeleteVideo, handleDeletePost, handleUpdatePostCategory, handleUpdatePostTitle,
        handleLikePost, handleAddComment, handleCommentReply, handleCreatePost,
    }
}
