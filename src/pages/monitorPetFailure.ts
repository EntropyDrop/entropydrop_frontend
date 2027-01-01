import type { LangData } from '../constants/lang'
import { petPhotoError } from './petLibrary/photoReceipt'

// Public receipts intentionally collapse infrastructure failures into generation_failed.
export function monitorPetFailure(current: LangData, code: string) {
  const zh = current.lang === 'zh-hans'
  switch (code) {
    case 'no_clear_cat_or_dog': return zh ? '未识别出猫或狗' : 'No clear cat or dog'
    case 'multiple_pets': return zh ? '照片中有多只宠物' : 'Multiple pets detected'
    case 'not_a_single_pet': return zh ? '无法确认只有一只宠物' : 'Could not identify a single pet'
    case 'invalid_image': return zh ? '无法读取照片' : 'Unreadable photo'
    case 'pet_limit': return zh ? '宠物数量已达上限' : 'Pet limit reached'
    case 'pet_private_pro_required': return zh ? '私密保存需要 Pro' : 'Private saving requires Pro'
    case 'missing_visibility': return zh ? '缺少作品可见性设置' : 'Missing visibility setting'
    case 'enqueue_failed': return zh ? '任务入队失败' : 'Could not enqueue job'
    case 'rq_missing': return zh ? '队列中的任务已丢失或过期' : 'Queue job missing or expired'
    case 'rq_failed': return zh ? '工作进程执行任务失败' : 'Worker failed to run job'
    case 'rq_stopped': return zh ? '任务已停止' : 'Job stopped'
    case 'rq_canceled': return zh ? '任务已取消' : 'Job canceled'
    case 'settlement_timeout': return zh ? '等待任务结果超时' : 'Timed out waiting for result'
    case 'pet_prompt_unavailable': return zh ? '待保存的提示词已失效' : 'Saved prompt unavailable'
    case 'pet_text_rejected': return zh ? '描述无法生成单只猫或狗' : 'Description did not yield one cat or dog'
    case 'pet_text_expired': return zh ? '文字输入在处理前已过期' : 'Description expired before processing'
    case 'pet_reference_unavailable': return zh ? '宠物参考图生成不可用' : 'Pet reference generation unavailable'
    case 'pet_species_mismatch': return zh ? '生成结果与所选种类不符' : 'Pet species mismatch'
    case 'pet_reference_rejected': return zh ? '未能从生成图识别出单只宠物' : 'Generated image did not yield one pet'
    case 'photo_expired': return zh ? '处理前照片已过期或丢失' : 'Input photo expired or missing'
    case 'pet_model_unavailable': return zh ? '宠物推理服务不可用' : 'Pet model unavailable'
    case 'invalid_result': return zh ? '生成结果未通过校验' : 'Invalid model output'
    default: return zh ? '未记录具体失败原因' : 'No specific cause recorded'
  }
}

export function petFailureGuidance(current: LangData, code: string) {
  const zh = current.lang === 'zh-hans'
  switch (code) {
    case 'no_clear_cat_or_dog':
    case 'multiple_pets':
    case 'not_a_single_pet':
    case 'invalid_image':
    case 'pet_limit':
    case 'pet_private_pro_required':
      return petPhotoError(current, code)
    case 'enqueue_failed':
    case 'pet_prompt_unavailable':
    case 'pet_text_expired':
    case 'photo_expired':
    case 'rq_missing':
    case 'settlement_timeout':
      return zh ? '检查宠物 Redis 连接、排队时长和工作进程心跳。' : 'Check pet Redis connectivity, queue delays and worker heartbeats.'
    case 'pet_reference_unavailable':
      return zh ? '核对旧版任务的生成记录。' : 'Check the original records for this legacy job.'
    case 'pet_text_rejected':
    case 'pet_reference_rejected':
    case 'pet_species_mismatch':
      return current.pet.fromText.rejected
    case 'pet_model_unavailable':
    case 'invalid_result':
      return zh ? '检查宠物推理服务的健康状态和返回格式。' : 'Check the pet inference service health and response format.'
    default:
      return zh ? '按任务 ID 和创建时间核对 API、后台结算和工作进程日志。' : 'Use the job ID and creation time to check API, settlement and worker logs.'
  }
}
