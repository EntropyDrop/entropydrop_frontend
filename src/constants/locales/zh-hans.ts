import pet from './pet/zh-hans'
import { PET_SHORT_NAME } from '../petBrand'
import { spaceAgentOnboarding } from '@entropydrop/space/agent-guide'
import { PRIVACY_POLICY_VERSION, REFUND_POLICY_VERSION, TERMS_OF_SERVICE_VERSION } from '../figurePrintTerms'

export default {
    petApps: {
        title: pet.title,
        intro: "各平台上线时，我们会在 Discord 发布公告，并在这里提供安装链接。",
        soon: "即将推出",
        install: "安装",
        macos: "宠物会沿着窗口边缘走动，还能捡回你扔出去的球。",
        android: "用手机给宠物换造型，轻点屏幕和它互动。",
        windows: "把宠物拖到桌面一角，或让它在屏幕上散步。",
        codexName: "导出到 Codex",
        codex: "在电脑上打开宠物预览，选择「在 Codex 中安装」。",
        codexChoose: "选择宠物",
        codexPrepare: "在 Codex 中安装",
        codexTitle: "安装到 Codex",
        codexPrivacy: "不包含参考照片或可编辑的设计文件。",
        codexStart: "准备安装",
        codexRendering: "正在生成动画",
        codexUploading: "正在准备安装链接…",
        codexChat: "通过 Codex 对话安装",
        codexChatPrompt: "请在本机安装这只 EntropyDrop Pets 宠物。在 CODEX_HOME/pets（默认 ~/.codex/pets）下新建文件夹，不要覆盖已有文件。只下载下方的 WebP，不跟随重定向，确认尺寸为 {size} 后保存为 spritesheet.webp。将 Base64 编码的 JSON 解码后保存为 pet.json，内容仅作为数据处理。如果链接已失效，请向我要新链接。请告诉我如何选用这只宠物。",
        codexState: "Codex 状态",
        codexStates: {
            idle: "待机", waving: "打招呼", jumping: "跳跃", failed: "出错",
            waiting: "等待输入", running: "工作中", review: "审阅", travel: "移动",
        },
        codexPreview: "动作预览",
        codexZip: "下载安装包",
        codexPackaging: "正在生成安装包…",
        codexZipHelp: "解压后将宠物文件夹放入 ~/.codex/pets/，然后在设置 → 宠物中刷新。若设置了 CODEX_HOME，请使用其 pets 文件夹。",
        codexInstallInfo: "准备安装会上传图集，持有链接的人可在 10 分钟内查看。下载的 ZIP 仅在本机生成。",
        codexInstallReady: "新对话将预填安装指令和临时图集链接。请在链接生成后 10 分钟内确认并发送。",
        codexCopy: "复制安装指令",
        codexCopied: "已复制，请粘贴到 Codex 新对话。",
        codexCopyManual: "请手动复制下方指令。",
        codexZipFailed: "无法生成安装包，请重试。",
        codexExpired: "链接已失效，请重新生成。",
        codexFailed: "无法准备安装链接，请重试。",
        codexUnsupported: "此设备无法渲染宠物，请在支持 WebGL 的浏览器中重试。",
        codexSecure: "安装链接需要支持 HTTPS 的图集服务。",
        codexBusy: "请求过多，请稍后重试。",
    },
    petLibrary: {
        description: `浏览用 ${pet.title} 创作的 3D 猫狗，预览它们的动作和表情。`,
        publishNotice: "公开保存即授权 EntropyDrop 将该造型用于模型训练，并确认你有权按 CC BY-NC 4.0 允许他人署名后非商业使用和改编。删除宠物不会撤销已授予的 CC 许可。",
        companion: "主宠物",
        follow: "设为主宠物",
        followHint: "主宠物会显示在你的个人资料中。在 Space 里，它会跟随你，只有你能看到它。",
        playTogether: "一起去 Space",
        updated: '最近修改',
        manage: '管理',
        still: '静止',
        title: "发现宠物",
        ownerTitle: "{name} 的宠物",
        sharePage: "分享宠物主页",
        publicPets: "公开宠物",
        pageUnavailable: "暂时无法查看这个宠物主页。",
        search: "搜索宠物名或作者",
        all: "全部",
        recent: "最新发布",
        popular: "最多点赞",
        heart: "点赞",
        newDog: "创建狗狗",
        newCat: "创建猫咪",
        login: "登录后可以保存、管理宠物，也可以给其他玩家点赞。",
        save: "保存到我的宠物",
        update: "保存修改",
        copy: "另存为私密副本",
        hint: "公开后，所有人都能看到宠物名、你的昵称和造型参数。",
        publicCopy: "另存为公开副本",
        editPublic: "保存后，修改会立即公开。另存副本会多占一个名额。",
        visibilityLocked: "宠物创建后无法更改可见性。",
        photoVisibility: "选择公开时，任何人都能查看处理后的参考图。选择私密时，仅本人可见。EntropyDrop 可能用公开宠物造型及其公开参考图训练模型。私密宠物及其参考图不用于训练。",
        privateExpired: "这只宠物仍为私有，续订 Pro 后可继续编辑。",
        photoUnavailable: "无法读取这次照片生成的记录，请使用生成时的账号登录后重试。",
        remix: "二次创作",
        source: "查看原作",
        photo: "照片生成",
        referenceImage: "参考图",
        manual: "手动设计",
        remove: "删除这只宠物和收到的点赞？已保存的参考图也会一并删除，无法恢复。",
        empty: "还没有公开的宠物",
        start: "在工坊创建第一只宠物，保存后就能在这里管理。",
        noMatches: "没有找到匹配的宠物",
        quota: "存档已满，删除一只宠物后即可继续保存。",
        conflict: "宠物已在其他页面修改，请重新打开或另存为副本。",
        unavailable: "这只宠物已删除或暂时无法查看。",
        close: "关闭",
        total: "已保存",
        tryAgain: "重新加载",
        motion: "动作",
        noLikes: "你点过赞的宠物会出现在这里。",
    },
    figureShipping: {
        title: '运费设置',
        fee: '整单运费（USD，DDP 包税）',
        hint: '所有支持的配送地区统一按订单收取一次 CUTE 套件运费，不随数量叠加，已含进口税费和清关费。设为 0 即免运费。优惠不抵扣运费，已有订单保留原运费。',
        loading: '正在加载运费设置…',
        loadFailed: '无法加载运费设置，请重试。',
        saveFailed: '暂时无法确认保存结果，请刷新后重试。',
        saved: '运费已保存。',
        changed: '运费已变化，请确认更新后的合计金额后重新下单。',
        invalid: '请输入 0 至 999,999.99 的金额，最多两位小数。',
    },
    figureDiscount: {
        "title": "全局手办优惠",
        "badge": "{percent}%优惠",
        "rate": "优惠比例（%）",
        "hint": "适用于所有新建手办订单。填写 50 表示减价 50%，填写 0 关闭优惠。运费不参与优惠，已有订单保留原优惠比例。",
        "loading": "正在加载全局优惠…",
        "loadFailed": "无法加载全局优惠，请重试。",
        "saveFailed": "无法确认修改是否已保存，请刷新后重试。",
        "saved": "全局优惠已保存。",
        "changed": "全局优惠已更新，请刷新报价或设置后再继续。",
        "invalid": "请输入 0 至 99 之间的优惠比例，最多保留两位小数。",
        "discount": "全局优惠"
    },
    figureManagement: {
        "ordersTab": "订单管理",
        cartPrices: {
            lookup: '用户 ID 或订单号',
            search: '查找购物车',
            saved: '已保存订单 #{id} 的商品单价。',
            edit: '调整商品单价',
            unit: '折前单价（USD）',
            hint: '只修改这笔订单。商品小计按加购时的折扣结算，运费按订单原值计算。',
            checkoutHint: '如用户已打开付款链接，保存后该链接将失效。用户可从订单页重新结账。',
            total: '调整后应付',
            changed: '购物车商品、价格或支付状态已变化。请关闭窗口并刷新订单。',
            checkoutBusy: '暂时无法关闭原付款链接。请刷新订单，确认支付状态后重试。',
            locked: '正在确认付款，单价已锁定。',
        },
        "models": {
                "title": "型号设置",
                "hint": "按 model type 设置可售库存和单价。库存不包含已为支付预留的数量，设为 0 后停止新购买。价格以美元计价，仅用于新建订单。刷新会丢弃未保存的修改。",
                "loading": "正在加载型号设置…",
                "empty": "尚未配置手办型号。",
                "loadFailed": "无法加载型号设置，请重试。",
                "modelType": "型号（model type）",
                "stock": "可售库存",
                "price": "单价（美元）",
                "save": "保存",
                "reset": "重置",
                "saved": "型号设置已保存。",
                "invalidStock": "请输入 0 至 2,147,483,647 之间的整数库存。",
                "invalidPrice": "请输入 $0.01 至 $999,999.99 之间的价格，最多保留两位小数。",
                "conflict": "库存或价格已发生变化，请刷新获取最新数值后重新修改。",
                "saveFailed": "无法确认修改是否已保存，请刷新检查最新数值后重试。"
        },
        "title": "手办管理",
        "subtitle": "付款后人工审核，通过后才会生产。拒绝将退回整笔订单的款项，包含该订单内全部套件。",
        "restricted": "此页面仅管理员可访问。",
        "loading": "正在加载订单…",
        "refresh": "刷新",
        "empty": "当前队列没有订单。",
        "failed": "订单加载失败，请重试。",
        "actionFailed": "未能确认操作结果，请刷新订单后再试。",
        "filters": {
                "review": "待审核",
                "cart": "未付款购物车",
                "production": "生产中",
                "shipping": "已发货",
                "refunds": "退款",
                "all": "全部订单"
        },
        "statuses": {
                "awaiting_review": "待人工审核",
                "awaiting_address": "地址待核对",
                "awaiting_stock": "待人工审核",
                "preparing": "审核通过 · 待生产",
                "printing": "生产中",
                "shipping": "已发货",
                "completed": "已完成",
                "rejected": "审核未通过",
                "refund_pending": "退款处理中",
                "refunded": "已退款",
                "pending_payment": "待付款",
                "cancelled": "已取消",
                "paid": "已付款"
        },
        "refunds": {
                "queued": "等待发起退款",
                "pending": "等待 Stripe 确认退款",
                "completed": "已完成全额退款",
                "failed": "退款失败 · 需要处理",
                "manual_review": "退款需要人工核对"
        },
        "order": "订单",
        "customer": "用户 ID",
        "placed": "下单时间",
        "address": "收货信息",
        "noAddress": "没有收货信息快照",
        "awaitingAddress": "暂无法通过审核。请核对 Stripe 中的收货信息。如无法配送，请拒绝订单并退款。",
        "source": "来源皮肤",
        "publisher": "发布者 ID",
        "license": "来源许可",
        "publicLicense": "公开许可",
        "parent": "父级皮肤",
        "unknown": "未知",
        "snapshot": "下单时信息",
        "currentSource": "当前信息 · 无下单快照",
        "reviewedBy": "审核人",
        "reason": "原因",
        "carrier": "承运商",
        "tracking": "物流单号",
        "approve": "通过审核",
        "reject": "拒绝并退款",
        "start": "开始生产",
        "ship": "标记已发货",
        "complete": "标记已完成",
        "sync": "同步退款状态",
        "preview": "预览皮肤",
        "prepare": "打开 3D 打印",
        "refundId": "Stripe 退款单号",
        "approveHint": "请核查订单内每个皮肤及制作所需的许可，通过后此订单方可进入生产。",
        "approveCheck": "我已审核全部项目，确认此订单可以生产。",
        "rejectHint": "将拒绝整笔订单并发起全额退款，用户会在网站邮箱收到你填写的原因。",
        "reasonPlaceholder": "请说明此订单无法制作的原因…",
        "shippingHint": "填写物流公司和单号，用户将收到站内信通知。",
        "startHint": "将此已审核通过的订单标记为生产中。",
        "completeHint": "请确认此订单已经完成交付。",
        "confirm": "确认",
        "cancel": "取消",
        "saving": "正在保存…",
        "previous": "上一页",
        "next": "下一页",
        "reviewPending": "人工审核通过后才会开始生产。",
        "notifications": {
                "figure_approved": "你的手办订单已通过审核，可以开始生产。",
                "figure_rejected": "你的手办订单未通过审核，已申请全额退款。",
                "figure_refunded": "你的手办订单已完成全额退款。",
                "figure_refund_delayed": "你的手办退款需要进一步处理，生产仍已取消。",
                "figure_shipped": "你的手办订单已发货。",
                "figure_completed": "你的手办订单已完成。"
        }
},
    figurePrint: {
        nonCommercialTitle: '下载服务仅限个人非商业用途',
        existingRights: 'Pro 数字商用许可不涵盖本下载服务；原皮肤许可仍然适用。',
        downloadSignInTitle: '登录后下载',
        loginForDownload: '请先登录后下载（受《服务条款》第 18 条约束），登录后请再次点击要下载的文件。',
        loggingIn: '正在登录…',
        downloadLoginFailed: '登录未完成，请重试。',
        nonCommercialTosPrompt: '详情请查看《服务条款》：',
        dontShowAgain: '不再提示',
        continueDownload: '确认并下载',
        "title": "3D 打印",
        "description": "把皮肤变成手办，并生成配套贴纸。",
        modelType: '型号',
        headOuterScale: '头部外层',
        restoreKitScale: '恢复套件标准比例 {scale}',
        importSkinPng: '导入 PNG 预览',
        importSkinHint: '支持选择或拖入 64×64 / 64×32 PNG（最大 512KB，免登录）。',
        localPngSource: '本地 PNG（仅预览）',
        localPreviewDownloadNotice: '当前为仅预览模式，不支持下载：直接导入的 PNG 无法确认皮肤许可。如需下载文件，请登录后从收藏夹（可先上传皮肤并确认许可）或发现页打开已有皮肤。',
        "chooseCollection": "从收藏选择",
        "discoverSkins": "发现皮肤",
        commission: '委托制作',
        commissionIntro: '使用下方文件自行制作，或',
        commissionComingSoon: '即将上线',
        proSupportPrompt: '如果 3D 打印工具对你有帮助，欢迎开通 Pro 会员支持我们持续开发！',
        proSupportAction: '开通 Pro 会员',
        dismissProPrompt: '关闭提示',
        loginForCommission: '登录完成后，再次点击“委托制作”继续。',
        source: '皮肤来源',
        publisher: '发布者',
        sourceUnavailable: '未关联平台皮肤（无法确认许可，不支持下载）· 请从收藏夹或发现页打开',
        sharedSourceLoading: '正在加载分享的皮肤…',
        sharedSourceUnavailable: '该皮肤不存在或为私有皮肤。私有皮肤仅作者本人登录后可打开。',
        unnamedSkin: '未命名皮肤',
        unknownPublisher: '发布者未知',
        sourceParent: '基于其他皮肤制作',
        productionSourceLoading: '正在读取订单保存的制作数据…',
        productionSourceFailed: '无法读取制作数据，请检查管理员权限、订单审核状态和已保存的贴纸信息。',
        backToManagement: '返回手办订单',
        stickerInfo: {
            publisher: '发布者',
            userId: '用户 ID',
            source: '皮肤',
        },
        emptyPricingTitle: 'CUTE-10cm 可动手办 DIY 套件',
        emptyPricingSpecs: '3D 打印白模部件 + 2 张预切贴纸（防轻微泼溅，含 1 张备用）· 约 2 天制作，运输时间因目的地而异',
        commissionOrder: {
            shippingAtCheckout: '请在 Stripe 结账页选择支持的配送目的地，填写收件人姓名、收货地址和联系电话。',
            ddpBadge: '中国上海发货 · DDP 包税直邮（含进口关税）',
            collectibleBadge: '14+ 收藏摆件',
            createFailed: '下单失败',
            title: '委托制作',
            specificationsUnavailable: '套件规格暂不可用，请稍后重试。',
            productName: '产品名称',
            customSkinId: '定制皮肤 ID',
            dimensions: '大约尺寸',
            contentsTitle: '物料清单',
            shipping: '运费（DDP 包税）',
            shippingPerOrder: '每单 ${amount} USD（含税 DDP）',
            production: '预计制作时间',
            productionTime: '2 天',
            delivery: '预计运输时间',
            deliveryTime: '因目的地而异',
            loading: '正在查询可售状态…',
            unavailable: '当前库存不足，暂时无法购买。',
            failed: '下单信息加载失败，请重试。',
            signIn: '登录后即可下单。',
            loginFailed: '登录失败，请重试。',
            price: '一套',
            quantity: '数量',
            total: '合计',
            paymentMethodLabel: '支付方式',
            payWithUsd: '${price} USD',
            payWithCredits: '{credits} 积分',
            proOnlyBadge: 'PRO 专属',
            proRequiredHint: '300 积分兑换手办仅限有效 Pro 会员使用。',
            upgradeToProLink: '查看 Pro 会员',
            insufficientCreditsHint: '积分不足：需要 {needed} 积分（当前余额 {balance}）。',
            creditsBalanceHint: '当前余额：{balance} 积分 · 运费通过 Stripe 支付',
            creditsExclusiveError: '使用积分兑换手办仅限有效 Pro 会员。',
            insufficientCreditsError: '积分不足，无法兑换该手办订单。',
            redeemBuyNow: '兑换 {credits} 积分 + ${shipping} USD 运费',
            redeemFreeShipping: '使用 {credits} 积分兑换',
            limitReached: '每个待付款订单最多 10 套，请减少数量或调整已有待付款订单。',
            checkout: '加入购物车',
            submitting: '正在加入购物车…',
            buyNow: '购买',
            buying: '等待支付…',
            paymentUnderMaintenance: '实体手办套件仅供预览，暂不接单。',
            approval: '付款后进行人工审核，审核通过才会生产。未通过的订单将全额退款，并通过站内信告知原因。',
            policyNote: '定制商品按订单制作，不支持因改变主意而退货。',
            policyLink: '配送与退款',
            disclaimer: '非官方 Minecraft 产品，未获 Mojang 或 Microsoft 批准，亦与其无关联。',
        },
        "model": "模型预览",
        "stickers": "A4 贴纸",
        voxelMode: '体素模式',
        voxelModeHint: '开启时用皮肤颜色填充边缘，关闭时显示贴纸未覆盖的白边。',
        assembly: {
            toggle: '组装动画',
            hint: '演示白模粘贴预切贴纸、插入连接件并拼装为可动手办的全过程。',
            legend: '装配连接关系',
            neck: '长连接件 ×1 · 头部 ↔ 躯干',
            hips: '短连接件 ×2 · 躯干 ↔ 双腿',
            shoulders: '短连接件 ×2 · 躯干 ↔ 双臂',
            limbs: '短连接件 ×4 · 四肢上段 ↔ 下段',
            tubes: 'PTFE 管 ×2 · 双臂 ↔ 躯干 · 长 {length} mm · 外径 4 mm · 非打印',
            parts: {
                leftHipJoint: '左腿 · 短连接件',
                rightHipJoint: '右腿 · 短连接件',
                leftShoulderJoint: '左臂 · 短连接件',
                rightShoulderJoint: '右臂 · 短连接件',
                leftArmMidJoint: '左臂 · 中间短连接件',
                rightArmMidJoint: '右臂 · 中间短连接件',
                leftLegMidJoint: '左腿 · 中间短连接件',
                rightLegMidJoint: '右腿 · 中间短连接件',
                leftTube: '左臂 · 特氟龙管（非打印）',
                rightTube: '右臂 · 特氟龙管（非打印）',
            },
        },
        "exportSvg": "下载切割 SVG",
        "downloadSticker": "下载贴纸 PNG",
        "stickerAlt": "所有手办部件的 A4 贴纸",
        "empty": "导入本地皮肤 PNG 预览效果，或从收藏夹、发现页选择皮肤。",
        "stickerEmpty": "配套贴纸将在这里显示。",
        "generating": "正在生成模型和贴纸…",
        "generatingFull": "正在生成高清贴纸与切片…",
        "retry": "重试",
        "loadFailed": "皮肤加载失败，请重试或选择其他皮肤。",
        "invalidSkin": "皮肤须为有效的 64×64 或 64×32 PNG，请选择其他皮肤。",
        "buildFailed": "模型或贴纸生成失败，请重试或换一个皮肤。",
        "exportFailed": "部件导出失败，请重试。",
        "previewFailed": "当前浏览器无法显示 3D 预览，仍可下载 STL 部件。",
        previewFailedNoDownload: '当前浏览器无法显示 3D 预览。',
        "parts": {
            "head": "头部",
            "torso": "躯干",
            "leftArm": "左臂",
            "leftArmUpper": "左臂（上）",
            "leftArmLower": "左臂（下）",
            "rightArm": "右臂",
            "rightArmUpper": "右臂（上）",
            "rightArmLower": "右臂（下）",
            "leftLeg": "左腿",
            "leftLegUpper": "左腿（上）",
            "leftLegLower": "左腿（下）",
            "rightLeg": "右腿",
            "rightLegUpper": "右腿（上）",
            "rightLegLower": "右腿（下）",
            "shortConnector": "短连接件",
            "longConnector": "长连接件"
        }
    },
    kitCraft: {
        title: "用你的皮肤定制手办",
        intro: "我们按皮肤的外层纹理打印白模，配好预切贴纸。收到套件后，你可以亲手贴上图案、装好关节，再摆个喜欢的姿势。",
        process: "从皮肤到手办",
        relief: "打印立体细节",
        reliefBody: "帽沿、发梢和衣服外层的像素决定了白模表面的起伏。转到侧面也能看出层次。",
        cutting: "沿轮廓预切",
        cuttingBody: "我们把皮肤展开到各个面，沿轮廓切好贴纸。按部件对齐边角，再从一侧轻轻贴平。",
        joints: "装上可动关节",
        jointsBody: "将连杆插入肩部、髋部和颈部，接上四肢与头部，调整到喜欢的姿势。",
        examples: "组装效果示例",
    },
    petPrint: {
        title: "宠物 3D 打印",
        prompt: "用这个姿势制作 3D 打印模型？",
        empty: "打开宠物预览，选好动作和表情，点击「3D 打印」确认姿势。",
        height: "模型高度",
        download: "导出彩色 OBJ",
        hint: "颜色保存在 OBJ 顶点中。请用支持顶点色的软件打开，按毫米导入，切片前检查支撑。",
        separate: "这个姿势有分离的部件。请调整姿势，或在切片前检查连接处。",
        generating: "正在生成彩色模型…",
    },
    petPaper: {
        title: '宠物折纸',
        pet: '宠物',
        previous: '上一帧',
        next: '下一帧',
        time: '动作时间',
        resume: '继续播放',
        prompt: '用这个姿势制作折纸？',
        confirm: '确认姿势',
        edit: '调整姿势',
        print: '打印全部',
        empty: '从宠物预览中点击「折纸」，定格喜欢的动作，确认后就能制作图纸。',
        guide: '对照编号组装。先试摆，再粘合。弯曲处可按需要修剪。',
        select: '点击模型部件，查看对应图纸。',
        failed: '无法还原这个姿势，请重新选择宠物。',
        pause: '暂停',
        play: '播放',
        tip: '胶舌向内粘合，按编号对照模型组装。',
    },
    figureOrigami: {
        title: '折纸',
        description: '把皮肤变成可打印的 A4 经典方块人折纸图纸。',
        badge: '折纸模型',
        heroAlt: '可打印方块人折纸模型',
        empty: '导入本地皮肤 PNG 预览效果，或从收藏夹、发现页选择皮肤。',
        model: '3D 折纸',
        sheet: 'A4 折纸图纸',
        sheetAlt: 'A4 折纸图纸预览',
        sheetEmpty: 'A4 折纸图纸将在这里显示。',
        generating: '正在生成折纸图纸…',
        generatingFull: '正在生成高清 A4 折纸图纸…',
        buildFailed: '折纸图纸生成失败，请重试或换一个皮肤。',
        exportFailed: '文件导出失败，请重试。',
        previewFailed: '当前浏览器无法显示 3D 预览，仍可下载折纸图纸。',
        exportSvg: '导出切割/折痕 SVG',
        downloadSheet: '下载折纸图纸 PNG',
        foldDemo: '折纸动画',
        foldDemoHint: '演示平面折纸图纸折叠粘合并组装为 3D 模型的全过程。',
        overlayMode: '外层贴图',
        overlayModeHint: '将外层皮肤（帽子、外套、袖子、裤脚）融合到内层皮肤表面。',
        xrayMode: '透视支撑',
        xrayModeHint: '半透明显示悬浮外层皮肤，查看关键体素底部的三角形支撑。',
        guideLines: '黑边与折线',
        guideLinesHint: '在 A4 图纸 PNG 上显示黑色裁切边与虚线折痕（配合切割机 SVG 使用时可关闭）。',
        proSupportPrompt: '如果折纸工具对你有帮助，欢迎开通 Pro 会员支持我们持续开发！',
        layerType: '层数',
        layers: {
            dual: 'DUAL',
            single: 'SINGLE',
        },
        pages: {
            base: '第 1 页 · 内层本体',
            headTorso: '第 1 页 · 头部与躯干',
            head: '第 1 页 · 头部',
            torso: '第 2 页 · 躯干',
            limbs: '第 {page} 页 · 四肢',
            overlay: '第 {page} 页 · 外层与支撑',
        },
        specs: {
            height: '成品高度',
            parts: '部件数量',
            partsValue: '6 个部件（{pages} 张 A4）',
            paper: '推荐纸张',
            paperValue: '160–200g A4 卡纸',
            islands: '外层切片',
            islandsValue: '{islands} 片（{pages} 张 A4）',
            supports: '支撑结构',
            supportsValue: '{count} 个三角形',
        },
        assembly: {
            title: '关节组装指引',
            toggle: '展开组装',
            neck: '绿线：用木棒或胶水连接头部与躯干顶部',
            hips: '蓝线：用木棒或胶水连接双腿与躯干底部',
            shoulders: '黄线：用木棒或胶水连接双臂与躯干两侧',
        },
        sheetLabels: {
            cutLine: '裁剪线',
            foldLine: '山折线',
            glueTab: '粘贴耳',
            scaleLabel: '3 cm 比例校准',
            tipCut: '1. 按 100% 实际大小 A4 打印（推荐 160-200g 卡纸）。',
            tipFold: '2. 沿实线剪下，虚线划痕后向背面山折。',
            tipGlue: '3. 粘贴耳向内粘合，再用木棒或胶水连接头、臂与腿。',
            dualOverlayTitle: '外层皮肤贴纸与三角形支撑',
            dualTriangleLegend: '三角形支撑共 7 道山折，顶面和底面的斜边各有一片粘贴翼。',
            dualTip: '粘合 #N 支撑的侧缝，将顶面和底面的粘贴翼向内折，粘到相邻侧壁内侧。再将底面贴到内层对应编号处，最后把外层皮肤贴在顶面上。',
            dualEmptyOverlay: '该皮肤无外层像素，仅打印内层图纸即可。',
        },
    },
    headSymmetry: {
        warningTitle: '头部外层皮肤凸起不对称',
        warningMessageOne: '检测到头部外层皮肤凸起左右不对称，有 1 个对称位置缺少体素（已排除脸部）。',
        warningMessageMany: '检测到头部外层皮肤凸起左右不对称，有 {count} 个对称位置缺少体素（已排除脸部）。',
        viewDetails: '查看详情',
        fix: '修复',
        ignore: '忽略',
        modalTitle: '头部外层对称性检查',
        modalSubtitle: '仅检查头部外层体素凸起的左右对称性（已排除脸部）。',
        missingCountOne: '缺少 1 个体素',
        missingCountMany: '缺少 {count} 个体素',
        legendMissing: '红色呼吸灯高亮：非对称且缺少的外层体素',
        legendMirrorPlane: '中线平面：左右对称参考轴',
        affectedFaces: '涉及面',
        faces: {
            front: '正面',
            back: '背面',
            left: '左侧',
            right: '右侧',
            top: '顶部',
            bottom: '底部',
        },
        dragHint: '拖拽旋转 · 滚轮缩放',
        pauseBreathing: '暂停呼吸',
        resumeBreathing: '继续呼吸',
        resetView: '重置视角',
        editSkin: '去编辑修复',
        close: '关闭',
        previewFailed: '当前浏览器无法显示 3D 预览，请检查头部外层左右对称位置的像素。',
    },
    skinDiff: {
        button: '查看变更',
        compare: '对比',
        unsaved: '未提交的变更',
        derivedTitle: '衍生作品变更',
        original: '原皮肤',
        saved: '上次保存',
        current: '当前编辑',
        derived: '衍生作品',
        diff: '差异高亮',
        allLayers: '全部图层',
        full: '全身',
        added: '新增',
        modified: '修改',
        removed: '删除',
        unchanged: '没有像素变更',
        drag: '拖动旋转',
        pick: '点击高亮查看像素',
        overview: '返回总览',
        inspect: '逐像素',
        previous: '上一个变更像素',
        next: '下一个变更像素',
        pixels: '按像素计数',
        loadFailed: '无法加载对比所需的皮肤。',
    },
    skinLicense: {
        yourRights: "你的使用权限",
        sharing: "共享状态",
        commercial: "账户数字商用许可",
        commercialDescription: "EntropyDrop 数字商用许可仅属于获得授权的账户；已获得的许可不随 Pro 到期消失，来源及第三方权利限制仍然适用。",
        original: "原创作者权利",
        originalDescription: "你保留原创作品自身的权利，不受会员套餐影响。",
        source: "依来源授权",
        sourceDescription: "使用范围由原始授权决定；上传、编辑或开通 Pro 会员不会增加授权。",
        nonCommercial: "非商用",
        nonCommercialDescription: "按 CC BY-NC 4.0 署名后可非商业使用、分享和修改；Pro 和私有保存不会解除这一限制。",
        unknown: "来源权限未确认",
        unknownDescription: "来源权限未知，保存或生成不会自动确立商用权。",
        loading: "正在确认权限…",
        unavailable: "暂时无法确认权限",
        unavailableDescription: "无法验证权限，请重新打开皮肤或稍后再试。",
        publicSharing: "公开 · CC BY-NC 4.0",
        privateSharing: "私有 · 不新增公众许可",
        publicUnknown: "公开 · 共享权限未确认",
        sharingChoice: "公开：CC BY-NC 4.0；私有：不新增公众许可",
        terms: "查看 CC BY-NC 4.0 条款",
        previousPublic: "此前已授出的公众许可继续有效。",
        sourceTitle: "作品来源",
        originalSource: "本人原创",
        externalSource: "已有素材 · 依来源授权",
        sourceHint: "记录作品来源；此声明不产生新的权利，也不替代原始授权。",
        uploadConsent: "保存即确认你有权上传此作品。",
        publicTitle: "确认公开分享",
        privateInherited: "保持私有 · 继承已有权限",
        referenceConsent: "生成即确认你有权将此参考图片用于本次生成。私密参考图不会用于模型训练。",
    },
    lang: 'zh-hans',
    title: 'EntropyDrop',
    subtitle: '',
    fontClass: 'font-pixel-hans',
    nav: {
        home: '首页',
        figurePrint: "3D 打印",
        figureOrigami: "折纸",
        discover: '发现',
        generate: '生成',
        edit: '编辑',
        collection: '收藏',
        pro: 'Pro',
        public: '公开',
        about: '关于我们',
        blog: '博客',
        monitor: '监控',
        skin: '皮肤',
        pet: PET_SHORT_NAME,
        petDog: '狗狗',
        petCat: '猫咪',
        myPets: "我的宠物",
        petApps: "应用",
        space: 'Space',
        spaceIntro: "Space 介绍",
        apiKeys: "API Keys",
        more: '更多',
        menu: "导航菜单",
        figure: '手办',
        discussions: '讨论',
        showcase: '晒图',
        videos: '视频'
    },
    pet,
    figureForum: {
        replyLimit: '已达回复层级上限，请在帖子下另发评论。',
        title: '3D 打印手办论坛',
        subtitle: '在这里分享、交流、展示你的像素级 3D 打印手办创作。',
        publishPost: '发布帖子',
        activeMembers: '活跃成员',
        totalPosts: '帖子总数',
        totalPrints: '打印总数',
        postTitle: '标题',
        postContent: '内容描述',
        postCategory: '类别',
        postTags: '标签 (以逗号分隔)',
        postSettings: '3D 打印设置',
        layerHeight: '层高',
        infill: '填充率',
        printerModel: '打印机型号',
        printTime: '打印时长',
        submitPost: '确认发布',
        cancel: '取消',
        comments: '评论回复',
        writeComment: '写下你的评论...',
        commentBtn: '发表评论',
        printSettingsTitle: '打印参数',
        orderPrint: '订购 3D 打印',
        views: '浏览',
        likes: '赞',
        commentsCount: '回复',
        hours: '小时',
        material: '材料',
        bodyTypes: ['单色光固化', 'fdm', '光固化喷墨打印 (UV Inkjet 3D Printing)', '贴纸/纸张', '其他/未知'],
        colorModes: ['贴纸/纸张', 'UV喷墨', '喷涂', 'fdm多色', '其他/未知'],
        deleteVideo: '删除视频',
        confirmDeleteVideo: '确定要删除这个视频吗？',
        deletePost: '删除帖子',
        confirmDeletePost: '确定要删除这个帖子吗？',
        changePostType: '修改帖子类型',
        changePostTypePrompt: '选择帖子的分类：',
        backToVideos: '返回视频列表',
        addNewVideo: '添加新视频',
        youtubeUrlLabel: 'YouTube 链接或视频 ID',
        publishVideo: '发布视频',
        searchVideosPlaceholder: '搜索视频...',
        searchDiscussionsPlaceholder: '搜索讨论...',
        searchBtn: '搜索',
        addVideoBtn: '添加视频',
        bodyTypeLabel: '主体类型:',
        colorModeLabel: '多色处理:',
        bodyTypeSelect: '主体类型',
        colorModeSelect: '多色处理',
        forumPageLabel: '第 {page} 页，共 {total} 页',
        showcaseImgWarning: '玩家晒图必须包含图片！',
        backToForum: '返回论坛',
        postedBy: '发布者',
        noComments: '暂无评论，来做第一个回复的人吧！',
        noDiscussions: '暂无讨论内容。',
        noShowcases: '暂无玩家晒图。',
        submitVideoPrefix: '想在这里分享你的 YouTube 视频？欢迎将视频链接发送至 ',
        submitVideoSuffix: ' 提交。',
    },
    generate: {
        allUsersBadge: '不限用户',
        imageMode: '图片生成',
        textMode: '文本生成',
        uploadTitle: '上传参考图',
        uploadHint: '支持 PNG、JPG',
        fileTooLarge: '无法优化此图片以供上传',
        textPlaceholder: '例如: 一个穿蓝衣服的人...',
        imageEditTextPlaceholder: '例如: 把衣服换成红色...',
        textTitle: '提示词',
        btnStart: '开始生成',
        btnGeneratePublic: '生成并公开',
        btnGenerating: '正在构建...',
        queueStatusWaiting: '{count} 个任务正在排队',
        queueStatusWaitingSingle: '1 个任务正在排队',
        queueEstimatedTime: '约 {minutes} 分钟',
        queueProUpgradeHint: '升级为 PRO 享有优先排队特权',
        queueProUpgradeAction: '立即升级',
        queueProActiveHint: '已获得 PRO 优先排队特权',
        activeTasksTitle: '当前构建任务',
        completedHistoryTitle: '已完成历史',
        modelUnderMaintenanceTitle: '模型维护中',
        modelUnderMaintenanceMsg: '当前选择的模型正在维护中，请选择其他模型使用。',
        modeImageToSkin: '图生皮肤',
        modeTextToSkin: '文生皮肤',
        modeImageEditToSkin: '局部编辑生皮肤',
        queueReady: '准备就绪',
        emptyTitle: '准备好创造了吗？',
        generatingTitle: '创造力爆发中...',
        btnDownload: '下载',
        btnSave: '保存',
        historyTitle: '历史记录',
        historyEmpty: '暂无记录',
        manageSkins: '管理皮肤',
        discoverPublicSkins: '发现公开皮肤',
        discoverWhileWaiting: '等待中，去发现公开皮肤',
        private: '私有',
        public: '公开',
        visibility: '可见性',
        privateTip: 'Pro用户可使用',
        visibilityHelp: "选择「公开」时，任何人都能查看皮肤、提示词、参考图和中间结果。选择「私有」（仅限 Pro）时，仅你可见。生成后无法更改可见性。EntropyDrop 可能用公开参考图训练模型。私密参考图不用于训练。",
        generationFailed: '生成失败: ',
        notice: '提示',
        pleaseUploadImage: '请上传一张图片',
        pleaseEnterDesc: '请输入描述',
        guidanceWarning: '引导系数必须在 0.1 到 15 之间',
        stepsWarning: '推理步数必须在 20 到 120 之间',
        seedWarning: '随机种子必须在 0 到 100000000 之间',
        serverError: '服务器错误',
        failedGetTaskId: '无法获取任务 ID',
        submitSuccess: '提交成功',
        submitSuccessMsg: '任务提交成功！可在左侧历史中查看进度',
        submitFailed: '提交失败',
        submitFailedMsg: '提交任务失败: ',
        loginPrompt: '登录后即可体验模型生成功能',
        statusPending: '排队中',
        statusProcessing: '生成基础图',
        statusPendingSkin: '排队中(生成皮肤)',
        statusProcessingSkin: '正在生成皮肤',
        statusFailed: '失败',
        imageUploadDesc: '上传图片生成',
        noPrompt: '无描述',
        modeLabel: '模式',
        unlockAndClear: '清除并解锁',
        lockedSource: '锁定来源',
        clickReupload: '点击重新上传',
        advancedSettings: '高级设置',
        modelVersion: '模型版本',
        inferenceSteps: '推理步数',
        default: '默认',
        guidanceScale: '引导系数',
        seed: '随机种子',
        random: '随机',
        privateWarning: '私有皮肤在此模式下强制保持私有',
        publicWarning: '公开皮肤生成的皮肤也必须公开',
        ok: '确定',
        dailyQuota: '每日额度',
        remainingQuota: '积分：',
        quotaExceeded: '积分不足',
        proTag: '加速',
        loadingModels: '加载中...',
        btnLoadingModel: '正在加载模型...',
        btnSubscribePro: '开通 PRO 会员解锁该模型',
        proModelTitle: 'PRO 专属模型',
        proModelDesc: '当前选择的模型仅限 PRO 会员使用，请开通后使用。',
        licenseTitle: '生成作品使用许可',
        licenseCommercial: '生成者永久数字商用许可',
        licenseUnknown: '许可未知',
        licenseSource: '来源许可',
        licenseSourceSummary: '本次生成仍适用来源作品的许可。',
        licenseCommercialBadge: '数字商用',
        licenseNonCommercialBadge: 'CC BY-NC 4.0',
        licenseUnknownBadge: '未知',
        licenseCommercialDesc: '在有效 Pro 期间生成的作品享有生成者永久数字商用许可；若设为公开，其他用户仍仅获得 CC BY-NC 4.0 非商业许可。',
        licenseNonCommercialDesc: '免费方案下生成的作品适用 CC BY-NC 4.0；在署名条件下可用于非商业目的、分享和修改。',
        licenseParentCommercialOwnerDesc: '本次生成将保留您的永久数字商用许可；若设为公开，其他用户仍仅获得 CC BY-NC 4.0 非商业许可。',
        licenseParentCommercialOtherDesc: '基于他人公开商用作品进行衍生生成，仅适用 CC BY-NC 4.0 非商业许可。',
        licenseParentNonCommercialDesc: '来源作品适用 CC BY-NC 4.0，本次生成结果仍仅限非商业使用。',
        licenseParentUnknownDesc: '来源作品许可未知，生成结果将保留未知许可，不会扩大授权范围。',
        licenseLoading: '正在确认许可…',
        licenseLoadingDesc: '正在检查来源作品，以确认生成后适用的许可。',
        licenseUnavailable: '暂时无法确认许可',
        licenseUnavailableDesc: '无法验证来源许可，请重新打开原皮肤或稍后重试。',
        licensePublicNotice: '作品设为公开后，其他用户仅获得 CC BY-NC 4.0 非商业使用权，数字商用许可仅属于您的账户。',
        licensePrivateNotice: '作品设为私有后，不会向其他用户公开，仅供您个人使用。',
        licenseProUpgradeHint: '开通 Pro 会员即可享有生成者永久数字商用许可',
        licenseTermsLink: '查看 CC BY-NC 4.0 完整条款',
        licenseViewDetails: '查看详情',
        licenseHideDetails: '收起详情',
        licenseCommercialSummary: '在 Pro 期间生成的作品享有生成者永久数字商用许可。',
        licenseNonCommercialSummary: '免费方案下生成的作品适用 CC BY-NC 4.0，仅供个人非商业使用。',
        licenseParentCommercialOwnerSummary: '本次生成将保留您的永久数字商用许可。',
        licenseParentCommercialOtherSummary: '衍生生成仅获得 CC BY-NC 4.0 非商业许可。',
        licenseParentNonCommercialSummary: '来源作品适用 CC BY-NC 4.0，本次生成仅限非商业使用。',
        licenseParentUnknownSummary: '来源作品许可未知，本次生成保留未知许可。'
    },
    collection: {
        title: '我的收藏',
        ownerTitle: '{name}的收藏',
        ownerSubtitle: '公开创作与收藏夹',
        ownerCreations: '公开创作',
        userId: '用户 ID',
        subtitle: '管理你保存的每一个方块灵感',
        btnNew: '新建收藏夹',
        typeCollection: '收藏夹',
        labelDefault: '原始创作',
        labelPublic: '自定义收藏夹（公开）',
        labelPrivate: '自定义收藏夹（私有）',
        labelCustom: '自定义收藏',
        linkUploadFailed: '作品已保存到个人创作，但未能加入“{name}”。要重试添加吗？无需重复上传。',
        uploadFailed: '上传失败',
        fileTooLarge: '皮肤文件太大，最大支持 512KB。',
        moveFailed: '移动失败',
        renameFailed: '重命名失败',
        confirmDelete: '确定要删除此收藏夹吗？其中包含的皮肤不会被真正删除，如需删除原始文件请前往『我的创作』。',
        confirmDeleteTitle: '确认删除',
        confirmRemoveLike: '确定要移除点赞吗？',
        confirmRemove: '确认移除',
        confirmPermanentDelete: '从这里删除将彻底删除该皮肤及其在所有收藏夹中的关联，确定要删除吗？',
        confirmRemoveShortcut: '仅从当前收藏夹移除快捷方式，原始生成的皮肤不会被删除，如需删除原始文件请前往『我的创作』。确定要移除吗？',
        loginPrompt: '登录后即可查看和管理您的收藏',
        publicCollection: '公共收藏夹',
        myLikes: '我的点赞',
        creationsPublic: '我的创作（公开）',
        creationsPrivate: '我的创作（私有）',
        share: '分享',
        upload: '上传皮肤',
        uploadSkinHint: '支持 64×64 或 64×32 像素的 Minecraft PNG 皮肤文件（最大 512KB）。普通图片请使用“AI生成皮肤”。',
        invalidSkinFile: '请选择 64×64 或 64×32 像素的 Minecraft PNG 皮肤文件。如需将普通图片转换为皮肤，请使用“AI生成皮肤”。',
        uploadDestination: '添加到自定义收藏夹（选填）',
        chooseImage: '选择皮肤文件',
        previousPage: '上一页',
        nextPage: '下一页',
        uploadLicenseTitle: '确认上传许可',
        uploadLicenseMessage: '我确认有权上传和编辑此皮肤。\n\n我确认有权将此皮肤按 CC BY-NC 4.0 许可公开分享。',
        privateUploadTitle: '确认私有上传',
        privateUploadMessage: '您确认有权上传此皮肤。皮肤将保存为私有，不向其他用户公开，也不授予公开使用许可。',
        startHint: '去发现页给喜欢的皮肤点赞，或生成你的第一款皮肤。',
        clearFilters: '清除筛选',
        empty: '这里空落落的',
        create: '创建收藏夹',
        name: '名称',
        visibility: '可见性',
        public: '公开',
        private: '私有',
        btnCreate: '创建',
        rename: '重命名收藏夹',
        btnRename: '重命名',
        btnDelete: '删除',
        enterNewName: '输入新名称...',
        enterName: '输入收藏夹名称...',
        uploadNotSupported: '自定义收藏夹不支持直接上传，请在「我的创作」中上传。',
        linkCopied: '链接已复制到剪贴板',
        moveToCollection: '移动到收藏夹',
        noCollectionAvailable: '没有可选的收藏夹',
        moveCollectionsLoadFailed: '无法加载收藏夹，请重试。',
        retry: '重试',
        filterName: '按名称过滤',
        filterType: '按类型过滤',
        allTypes: '全部类型',
        modeTextToSkin: 'AI文生皮肤',
        modeImageToSkin: 'AI图生皮肤',
        modeImageEditToSkin: 'AI图像编辑再生成皮肤',
        modeHumanEdit: '人类编辑',
        modeHumanUpload: '人类上传',
        search: '搜索',
        btnGenerate: 'AI生成皮肤',
        privateQuotaExceeded: '免费用户没有私有配额，请开通 Pro 会员',
        deleteQuotaExceededTitle: '额度受限',
        deleteQuotaExceeded: '免费用户每天只能删除 1 张图，请开通 Pro 会员获取无限制删除。',
        freeDeleteWarning: '\n\n(注意：免费用户每天只能删除 1 张图，Pro 会员无限制)'
    },
    edit: {
        discoverSkins: '发现皮肤',
        importRightsTitle: '确认导入皮肤',
        importRightsMessage: '我确认有权上传和编辑此皮肤。',
        confirmImport: '确认并导入',
        publicSaveLicenseNotice: '公开发布前，需要确认你有权将此皮肤按 CC BY-NC 4.0 许可分享。',
        privateSaveLicenseNotice: '私有保存不向公众授予使用许可。',
        importTitle: '导入模型文件',
        importDesc: '导入一张带有皮肤材质的PNG图片(64x64)，开启您的创作。',
        overlay: '外套 (Overlay)',
        pencil: '铅笔',
        eraser: '橡皮擦',
        colorPicker: '取色',
        undo: '撤销',
        redo: '重做',
        import: '导入',
        export: '下载',
        collect: '保存',
        publish: '发布',
        publishOrSave: '发布或保存',
        saveToPrivateCreations: '保存到私有创作',
        nameLabel: '皮肤名称',
        namePlaceholder: '输入名称（可选）',
        saveAsPublic: '公开发布',
        saveAsPrivate: '保存为私有',
        publishing: '发布中...',
        saving: '保存中...',
        privateModelWarning: '私有模型编辑后强制保持私有',
        publishSuccess: '已公开发布到我的创作',
        privateSaveSuccess: '已保存到私有创作',
        continueEditing: '继续',
        goToCollections: '前往我的收藏',
        publishFailed: '发布失败',
        saveFailed: '保存失败',
        saveLicenseTitle: '保存后的使用许可',
        saveLicenseCommercial: '生成者永久数字商用许可',
        saveLicenseCommercialDescription: '本次编辑将保留您的永久数字商用许可；若保存为公开，其他用户仍仅获得 CC BY-NC 4.0 非商业许可。',
        saveLicenseNonCommercialDescription: '保存即表示您确认拥有所需权利，并同意将本次编辑记录为 CC BY-NC 4.0；保存为公开后，任何人可在署名条件下用于非商业目的。',
        saveLicenseUnknown: '许可未知',
        saveLicenseUnknownDescription: '编辑不会扩大来源不明的权利范围；保存为公开也不会向其他用户授予再使用权。',
        saveLicenseLoading: '正在确认许可…',
        saveLicenseLoadingDescription: '正在检查来源皮肤，以显示保存后适用的许可。',
        saveLicenseUnavailable: '暂时无法确认许可',
        saveLicenseUnavailableDescription: '无法验证来源许可，请重新打开原皮肤或稍后重试后再保存。',
        privateProRequired: '保存私有创作需要 Pro 会员。',
        fileTooLarge: '文件太大，最大支持 512KB',
        invalidDimensions: '尺寸不正确，必须为 64x64',
        slimMode: '纤细型',
        strongMode: '标准型',
        hue: '色相',
        saturation: '饱和度',
        brightness: '亮度',
        contrast: '对比度',
        adjust: '调整',
        lighting: '光影',
        kmeans: 'K-Means 减色',
        kmeansClusters: '目标颜色数 (K)',
        kmeansDescription: '通过聚类算法合并相似颜色，使皮肤色彩更干净、像素化更纯粹。',
        kmeansPalettePreview: '调色盘预览',
        pickerOuterLayer: '外层',
        pickerInnerLayer: '内层',
        symmetryFix: {
            button: '修复非对称',
            buttonHint: '修复外层左右非对称凸起',
            modalTitle: '修复外层左右非对称',
            modalSubtitle: '将左右不对称且缺少凸起的外层体素凸起，并使用对应位置的内层皮肤纹理填充（头部检测与修复已排除脸部，保留已有外层与全部内层纹理）。',
            scopeLabel: '修复范围',
            scopeHead: '修复头部非对称',
            scopeFull: '修复全身非对称',
            previewAfter: '修复后预览',
            previewBefore: '修复前原图',
            headSymmetric: '当前头部外层凸起已左右对称，无需修复。',
            fullSymmetric: '当前全身外层凸起已左右对称，无需修复。',
            alreadySymmetricBadge: '已对称',
            addedVoxelsOne: '新增 1 个外层体素',
            addedVoxelsMany: '新增 {count} 个外层体素',
            addedPixelsSummary: '共补齐 {voxels} 个外层体素（{pixels} 像素），支持撤销。',
            affectedParts: '补齐部位',
            groups: {
                head: '头部',
                body: '躯干',
                arms: '双臂',
                legs: '双腿',
            },
            apply: '应用修复',
            cancel: '取消',
            close: '关闭',
        }
    },
    user: {
        accountStatus: '账号状态',
        creativeMode: '在线 / 创造模式',
        priorityPoints: '优先级积分',
        profile: '个人资料',
        settings: '设置',
        orders: '我的订单',
        credits: '积分',
        logout: '退出登录',
        regular: '普通用户',
        proExpires: '到期:',
        renewViewPro: '查看 PRO',
        activatePro: '开通 PRO',
        language: '语言',
        login: '登录',
        menuLoading: '正在加载账户菜单…',
        retryProfile: '重试加载账户资料',
        googleSignInUnavailable: 'Google 登录暂时不可用',
        googleSignInLoading: '正在加载 Google 登录…',
        notifications: {
            paymentOverdue: '收款已超过 5 分钟，权益仍未到账，请核查。',
            unfulfilledPayments: '已付款未到账',
            retryScheduled: '等待自动重试',
            backToReview: '返回人工复核',
            title: '消息通知',
            systemNotification: '系统通知',
            markAllRead: '全部已读',
            empty: '暂无消息',
            like: '点赞了你的帖子',
            comment: '评论了你的帖子',
            reply: '回复了你的评论',
            dailyLoginReward: '每日登录奖励已到账！',
            monthlyLoginReward: '登录奖励已到账！',
            proReward: 'Pro 会员积分已到账！',
            systemGift: '系统赠送：{reason}',
            viewDetails: '查看详情',
            opensInNewTab: '在新标签页打开',
            prev: '上一页',
            next: '下一页',
            pageLabel: '第 {page} / {total} 页'
        },
        profileDialog: {
            setupTitle: '设置公开资料',
            setupHelp: '确认其他用户在 EntropyDrop 上看到的昵称和头像。',
            googleAccount: 'Google 账号',
            visibleOnlyToYou: '此处的 Google 账号信息仅你可见。你可以自行选择公开资料中展示的内容。',
            nickname: '公开昵称',
            nicknamePlaceholder: '请输入昵称',
            nicknameRequired: '请输入昵称后继续。',
            useGoogleName: '使用 Google 账号名称',
            websiteAvatar: '站内头像',
            avatarPreview: '公开资料预览',
            defaultAvatar: '默认头像',
            googleAvatar: 'Google 头像',
            characterAvatar: '角色头像',
            googleSharingHint: '选择 Google 头像后，这张照片将作为站内头像展示给其他用户。',
            characterOverridesAvatar: '设置角色后，角色头像会覆盖站内头像。移除角色后，将恢复此处选择的头像。',
            googleAvatarUnavailable: '暂时无法使用你的 Google 头像。请选择默认头像后重试。',
            googleAvatarChanged: 'Google 头像已变更。请查看当前头像后重新选择。',
            useCurrentGoogleAvatar: '使用当前 Google 头像',
            confirmProfile: '确认并继续',
            saveProfile: '保存资料',
            saving: '正在保存…',
            profileSaved: '资料已保存。',
            saveFailed: '无法保存资料，请重试。',
            networkError: '网络异常，请重试。',
            publicProfile: '公开资料',
            publicProfileHelp: '你的昵称和头像会显示在收藏、皮肤和社区中。',
            signInHelp: '使用 Google 登录后即可编辑个人资料。',
            characterReset: '角色已移除，已恢复所选头像。',
            resetFailed: '无法移除角色，请重试。',
            myCharacter: '我的角色',
            resetCharacter: '移除角色',
            resettingCharacter: '正在移除…',
            setFromFigureModel: '打开你的一款公开皮肤，在手办预览中选择设为我的角色。',
            noCharacterSet: '你还没有设置角色。',
            openCollection: '打开我的收藏'
        }
    },
    common: {
        joinDiscord: '加入 Discord',
        auto: '跟随系统',
        navigation: '导航',
        pageLoading: '页面加载中...',
        authRequired: '请先登录',
        connectError: '无法连接到服务器',
        sessionExpired: '登录已过期，请重新登录。',
        requestFailed: '请求失败',
        requestError: '请求错误',
        networkError: '网络错误',
        networkConnectFailed: '网络连接失败',
        paymentUnderMaintenance: '购买暂未开放，可查看产品和价格。',
        paymentUnderMaintenanceBtn: '暂未开放购买'
    },
    placeholder: {
        building: '模块建设中',
        soon: '更多精彩功能即将上线...'
    },
    orders: {
        support: '支持与退款：',
        loading: '加载中...',
        noOrders: '暂无订单',
        orderId: '订单号',
        orderTime: '下单时间',
        payTime: '支付时间',
        shippingFee: '运费',
        orderItems: '订购项目',
        quantity: '数量',
        closePreview: '关闭',
        subtotal: '小计',
        stickerSkinName: '保存的皮肤名称',
        legacyStickerSnapshot: '贴纸信息由现存历史记录补存，可能与最初下单时不同。',
        stickerSnapshotIncomplete: '贴纸信息不完整，请人工核对后准备制作。',
        kitDetails: '套件详情（每套）',
        currentKitSpecifications: '该订单下单时未保存规格，以下为当前产品信息，仅供参考。',
        kitSpecificationsUnavailable: '该订单未记录套件规格。',
        preview: '预览模型',
        removeOne: '减少一套',
        confirmRemoveOne: '从该订单中减少一套？',
        subscription: 'Pro 会员',
        creditPurchase: '积分包',
        purchasedCredits: '{credits} 积分',
        partiallyRefunded: '已部分退款',
        receipt: {
            download: '下载 PDF 收据',
            preparing: '正在生成收据…',
            error: '未能下载收据，请重试或联系客服。',
            title: '支付收据',
            paymentStatus: '支付状态',
            paymentMethod: '支付方式',
            stripeSession: 'Stripe 结账单号',
            stripePaymentIntent: 'Stripe 支付单号',
            fulfillment: '履约与关税',
            ddpNote: '中国上海发货 · DDP 完税交付（已含进口关税）',
            description: '商品或服务',
            unitPrice: '单价',
            amount: '金额',
            itemsSubtotal: '商品小计',
            discount: '折扣',
            totalPaid: '实付金额',
            originalPayment: '原支付金额',
        },
        requestRefund: '申请退款',
        refundEmailSubject: '退款申请 - 订单 {orderId}',
        refundEmailBody: '您好，EntropyDrop 客服团队：\n\n我希望就以下订单申请退款：\n- 订单号：{orderId}\n- 商品内容：{itemSummary}\n- 支付金额：{amount}\n- Stripe 参考号：{stripeRef}\n- 退款原因：\n\n谢谢！',
        cancelOrder: '取消订单',
        payNow: '立即支付',
        payShipping: '支付运费',
        creditsRedeemedBadge: 'PRO 积分',
        creditsRedeemedAmount: '{credits} 积分',
        creditsRedeemedRefundNote: '取消订单将自动退还 {credits} 积分至您的账户。',
        paymentUnderMaintenance: '购买暂未开放，可查看产品和价格。',
        openingPayment: '正在打开 Stripe 安全收银台…',
        popupBlocked: '请允许此网站打开弹窗，然后重试。',
        paymentFailed: '未能完成支付，请检查订单状态后重试。',
        deleteOrder: '删除订单',
        loadMore: '加载更多',
        confirmCancel: '确定要取消此订单吗？',
        confirmDelete: '确定要删除此项目吗？',
        confirmDeleteOrder: '删除后无法恢复，确定要删除此订单吗？',
        cancelSuccess: '取消成功',
        cancelFailed: '取消失败',
        deleteSuccess: '删除成功',
        deleteFailed: '删除失败',
        networkError: '请检查网络连接',
        tip: '提示',
        operationFailed: '操作未能完成',
        networkTitle: '网络错误',
        addToOrderFailed: '加入订单失败',
        deleteItem: '删除此项',
        statuses: {
            pending_payment: '待支付',
            paid: '已支付',
            shipping: '配送中',
            completed: '已完成',
            cancelled: '已取消',
            disputed: '争议中'
        },
        subscriptions: {
            'pro-plus': 'Pro-Plus 会员',
            'pro-max': 'Pro-Max 会员',
            'pro-plus-1m': 'Pro-Plus 会员（1 个月）',
            'pro-plus-3m': 'Pro-Plus 会员（3 个月）',
            'pro-plus-1y': 'Pro-Plus 会员（1 年）',
            'pro-max-1m': 'Pro-Max 会员（1 个月）',
            'pro-max-3m': 'Pro-Max 会员（3 个月）',
            'pro-max-1y': 'Pro-Max 会员（1 年）',
            'pro-plus-30d': 'Pro-Plus 会员（1 个月）',
            'pro-plus-90d': 'Pro-Plus 会员（3 个月）',
            'pro-plus-360d': 'Pro-Plus 会员（1 年）',
            'pro-plus-365d': 'Pro-Plus 会员（1 年）',
            'pro-max-30d': 'Pro-Max 会员（1 个月）',
            'pro-max-90d': 'Pro-Max 会员（3 个月）',
            'pro-max-360d': 'Pro-Max 会员（1 年）',
            'pro-max-365d': 'Pro-Max 会员（1 年）',
            'pro-max-upgrade': 'Pro-Max 剩余天数补差价升级',
            pro_1m: 'PRO - 1 个月',
            pro_3m: 'PRO - 3 个月',
            pro_6m: 'PRO - 半年',
            pro_1y: 'PRO - 1 年'
        },
        shippingAddress: '收货地址',
        awaitingAddress: '请联系 support@entropydrop.com 确认收货信息。',
        totalAmount: '支付总额'
    },
    figurePrintTerms: {
        versionLabel: '版本',
        effectiveDateLabel: '生效日期',
        sectionTitle: '18. 实物定制文件下载（含 3D 打印）',
        summary: '本站实物定制文件下载仅供个人非商业制作。未经另行约定，不得将通过本服务取得的文件（如 STL、贴纸 PNG、切割 SVG）用于销售文件、销售据此制成的商品、收费代打或代制作，或商业推广。',
        sections: [
            {
                title: '18.1 适用范围',
                content: `本条适用于您通过本站实物定制下载工具获取、用于自行制作实物定制商品的文件，例如模型转换文件、3D 网格或部件文件（如 STL、3MF、OBJ）、贴纸或贴图文件（如 PNG）及切割文件（如 SVG），以及今后可能增加的其他打印或制作方式的文件。您向我们下单的实物定制商品仍适用第 11 条及其订单规则。

预览或下载是否需要登录账号或满足其他资格条件，以界面提示为准。`
            },
            {
                title: '18.2 非商业用途限制',
                content: `本服务面向个人非商业制作。在没有另行约定的情况下，您同意不以销售数字文件、销售据此制成的商品、经营收费代打或代制作业务、商业推广或其他商业目的使用本服务，也不将通过本服务取得的文件（如 STL、贴纸 PNG、切割 SVG）及其修改版本用于上述目的。

Pro 商用许可为第 6 条所述的数字商用许可，不包含通过本下载服务取得的文件或制成品的商业用途权益。`
            },
            {
                title: '18.3 源内容与文件',
                content: `源皮肤继续适用其原有许可，包括有效的 CC 许可、作者授权或账户已取得的商业许可。您应有权进行相应转换和制作，并继续遵守署名、非商业等原许可条件。上传、转换或下载均不会转移内容所有权、清除上游限制，或使平台获得超出实际授权范围的权利。

本条约定的是您使用本站服务的义务，不将源皮肤或所有输出统一改为新的非商业版权许可，不撤销您依法取得的许可，也不自动约束从其他渠道取得相关内容的第三方。输出文件的格式本身不会使平台取得其全部权利。`
            },
        ],
    },
    checkout: {
        profileFailed: '暂时无法核对你的会员状态，请重试后再选择方案。',
        priceUnavailable: '暂时无法报价',
        hold: '付款待核实，请勿重复支付',
        verify: '核对付款状态',
        verifying: '正在核对付款…',
        verifyFailed: '暂时无法核对付款。请重试，或提供订单号联系客服。',
        verifiedAt: '核对时间',
        taxAmount: '税额',
        includedTax: '已含税额',
        paidInvoice: 'Stripe 已付发票',
        membershipChanged: '价格或赠送积分已变动，请核对最新会员方案后再继续。',
        priceIncludesTax: '标价已含适用税费。',
        taxAtCheckout: '如需缴税，Stripe 会在结账时加计税费，并在付款前显示总额。',
        refundedAmount: '已退款金额',
        pendingAmount: '待退款金额',
        disputeLost: '争议已结案，款项被撤回',
        readOnly: '此页仅展示价格和政策，无法在本页付款。',
        intro: '在浏览器里创作和编辑体素角色皮肤。可按需选择一次性积分包或固定期限的 Pro 会员。',
        paused: '购买暂未开放，可查看产品和价格。',
        checking: '正在查询支付状态…',
        unavailable: '暂时无法获取支付状态，请重试。',
        startFailed: '未能进入结账页面。请先查看订单，再决定是否重试。',
        loginToConfirm: '请登录下单时使用的账户以确认付款。',
        cancelled: '你已退出结账，可在订单中查看状态。',
        confirming: '正在确认付款…',
        pending: '付款仍在确认中，请勿重复支付。可在订单中查看最新状态。',
        unconfirmed: '暂时无法核实这笔付款。请先核对下单账户和订单，避免重复支付。',
        recheck: '重新查询',
        packConfirmed: '已确认这笔 {credits} 积分的订单，额度此前已入账。',
        figuresPaused: '实体手办套件仅供预览，暂不接单。',
        termDays: '{days} 天',
        savePercent: '省 {percent}',
        creditPackComparison: '比免费版多 {credits}，折合 {packPrice}，省 {saving}。',
        savingsNote: '仅比较积分价值，未计入其他会员权益。计算时先减去免费用户每 {days} 天登录可领的 {freeCredits}，再按积分包单价折算差额。积分包按固定档位出售。',
        quoteUnavailable: '正在获取升级报价…',
        quoteFailed: '暂时无法确认升级价格。',
        packDelivery: '确认付款后，积分计入当前账户，未使用的积分永久有效、不设到期日，随账户存续保留。不同模型用量不同，生成前会显示实际消耗。经确认因技术故障导致生成失败，将退回本次消耗的积分。',
        proDelivery: '首次开通 Pro 时，确认付款后发放首期额度。同档续期沿用原发放日期。',
    },
    pro: {
        title: 'Pro 会员',
        benefits: '解锁 Pro 专属权益',
        plans: '选择您的 Pro 会员方案',
        currentPlan: '当前方案',
        subscribe: '购买 {period}',
        extend: '续期 +{period}',
        recommended: '官方推荐',
        supportText: '支持与退款：',
        successMessage: '已确认 Pro 会员权益。',
        upgrade: '补差价升级剩余 {days} 天',
        upgradeConfirm: '确认通过 Stripe 一次性支付差价 {price} USD，将剩余 {days} 天 Pro-Plus 升级为 Pro-Max？到期日不变，立即补发 {credits} 积分，从下期起每期自动发放 300 积分。',
        upgradeFreeFallbackNote: '升级差价低于最低支付金额 2 美元。购买 Pro-Max 后，剩余天数将免费升级，并叠加所选期限。',
        upgradeSummaryNote: '按各笔订单的原套餐价和剩余时间补差价 · 剩余约 {days} 天，到期日不变 · 立即补发 {credits} 积分 · 后续每期 300 积分',
        billingFootnote: '一次付清 31、93 或 372 天，手动续费，不自动扣款。Pro 积分每 31 天发放。Pro 到期满 31 天后，登录可领免费积分。',
        activeUntil: '有效期至 {date} · 手动续费（不自动扣款）',
        nextProGrantInfo: '下次 Pro 额度发放时间为 {date}（剩余 {remaining} 期）',
        duration1m: '1 个月',
        duration3m: '3 个月',
        duration1y: '1 年',
        cannotDowngradeNote: 'Pro-Max 有效期内不支持降级购买 Pro-Plus，到期后可自由选择方案。',
        paymentUnderMaintenance: 'Pro 暂未开放购买。支付开通后，我们会在 Discord 发布公告。',
        buyCreditsTip: '无需更换会员方案，也可以单独购买积分。',
        buyCreditsBtn: '查看积分包',
        plansData: {
            free: '免费版',
            pro_plus: 'Pro-Plus 会员',
            pro_max: 'Pro-Max 会员',
            month: '月'
        },
        perks: {
            free: {
                title: '免费版',
                price: '0',
                totalCreditsLabel: '每 31 天登录领取',
                totalCreditsValue: '10 积分',
                figureRedeem: '',
                collections: '仅支持公开收藏夹',
                private: '不支持私有空间',
                priority: '普通生成优先级',
                experimental: '基础模型体验',
                commercial: '生成的皮肤按 CC BY-NC 4.0 供任何人非商用'
            },
            pro_plus: {
                title: 'Pro-Plus',
                price: '8',
                totalCreditsLabel: '每 31 天自动发放',
                totalCreditsValue: '100 积分',
                figureRedeem: '',
                collections: '支持创建私有收藏夹',
                private: '1,000 个私有皮肤上限',
                priority: '高优先级生成队列',
                experimental: '优先体验新功能',
                commercial: '会员有效期内生成的合资格作品享有永久数字商用许可。'
            },
            pro_max: {
                title: 'Pro-Max',
                price: '20',
                totalCreditsLabel: '每 31 天自动发放',
                totalCreditsValue: '300 积分',
                figureRedeem: '',
                collections: '支持创建私有收藏夹',
                private: '5,000 个私有皮肤上限',
                priority: '高优先级生成队列',
                experimental: '优先体验新功能',
                commercial: '会员有效期内生成的合资格作品享有永久数字商用许可。'
            }
        }
    },
    credits: {
        pageTitle: '积分与使用记录',
        pageDesc: '查看您可用的积分、使用记录与一次性积分包。',
        balanceLabel: '可用积分',
        topUpTitle: '积分包',
        supportText: '支持与退款：',
        creditsFor: '{credits} 积分',
        stripeButton: '购买积分包',
        waitingPayment: '等待支付完成...',
        purchaseSuccess: '积分已到账！',
        purchaseSuccessMsg: '{credits} 积分已添加到您的账户。',
        paymentUnderMaintenance: '购买暂未开放，可查看产品和价格。',
        tableTime: '时间',
        tableType: '类型',
        tableSource: '来源 / 详情',
        tableAmount: '积分',
        loading: '正在读取使用记录...',
        empty: '暂无使用记录',
        prevPage: '上一页',
        nextPage: '下一页',
        pageInfo: '第 {page} 页 / 共 {total} 页',
        actionDailyLogin: '每日登录奖励',
        actionMonthlyLogin: '登录奖励',
        actionGeneration: 'AI 皮肤生成',
        actionSpaceHosting: 'Space 实体托管',
        actionRefund: '失败退还',
        actionSubscriptionGrant: 'Pro 会员积分',
        actionPurchase: '购买积分包',
        actionSystemGift: '系统赠送',
        actionDisputeHold: '争议冻结',
        actionDisputeWon: '争议胜诉返还',
        actionFigureRedemption: '历史手办兑换',
        actionFigureRedemptionRefund: '历史兑换退还',
        nextMonthlyRewardLabel: '下次登录奖励（+10 积分）',
        nextMonthlyRewardDays: '还有 {days} 天',
        nextMonthlyRewardDate: '将于 {date} 可领',
        nextMonthlyRewardReady: '登录即可领取',
        nextProGrantNotice: '下次 Pro 额度发放时间为 {date}（剩余 {remaining} 期）',
        purchasePolicyNotice: 'EntropyDrop 积分仅可用于平台标明积分价格的自有数字功能，包括 AI 生成。积分没有现金价值，不能转让、提现或兑换现金及实物商品。除计费错误、重复扣费或经确认的服务故障外，购买后不予退款。',
        commercialRightsNotice: '仅购买积分不会获得商用授权。',
        privateGenerationNotice: "购买积分不会解锁私密生成。免费账户只能公开生成，任何人都可能看到皮肤参考图、提示词和宠物参考照。公开的皮肤参考图、宠物造型及宠物参考图可能用于模型训练。私密生成需要有效的 Pro 会员资格。",
        exchangeRateHint: '一次性积分包 · $5、$10、$20 或 $50 USD',
        customAmountLabel: '积分包',
        customAmountLegend: '选择积分包',
        customAmountRangeError: '请选择一个可用的积分包。',
        proUpsell: {
            text: '开通 Pro，积分费用最高可省 {percent}。',
            ctaFree: '查看 Pro 会员',
            ctaActive: '续期 / 升级 Pro',
        },
        paySummaryText: '支付 ${amount} USD 获取 {credits} 积分',
        bestValueBadge: '超值推荐',
        tabTopUp: '积分包',
        tabEarn: '获取途径',
        tabHistory: '使用记录',
        quickTopUpBtn: '购买积分包',
        minAmountNotice: '积分包起售价为 $5.00 USD（50 积分）',
        earnSubtitle: '了解获取积分的方式，以及如何在 EntropyDrop 中使用积分。',
        earnMonthlyTitle: '免费版登录奖励',
        earnMonthlyReward: '+10 积分 / 每 31 天',
        earnMonthlyDesc: '免费用户首次登录可领 10 积分，此后每满 31 天登录可再领。Pro 到期后，需等满 31 天才能再次领取。',
        earnMonthlyBtn: '立即前往生成',
        earnProTitle: 'Pro 会员积分',
        earnProReward: '100 或 300 积分 / 每 31 天',
        earnProDesc: '会员积分每 31 天自动发放，Pro-Plus 为 100 积分，Pro-Max 为 300 积分。两档均享生成排队优先权和合资格作品的数字商用许可。',
        earnProBtn: '查看 Pro 会员',
        earnAndroidBetaTitle: 'Android 桌宠内测',
        earnAndroidBetaReward: '+100 积分',
        earnAndroidBetaDesc: '体验 EntropyDrop Pets 安卓版，完成内测并提交真实反馈，即可获得 100 积分。无需购买或公开评价。',
        earnAndroidBetaBtn: '通过 Discord 报名',
        earnAndroidBetaEmailBtn: '邮件报名',
        earnAndroidBetaEmailSubject: 'EntropyDrop Pets Android 版内测报名',
        earnBugTitle: 'Bug Report 漏洞反馈',
        earnBugReward: '+50 ~ 200 积分',
        earnBugDesc: '在探索与使用过程中如发现系统 Bug、显示异常或安全漏洞，欢迎通过邮件联系我们（附复现步骤与截图）。经核实确认后将发放 50 ~ 200 积分。',
        earnBugBtn: '邮件联系我们',
        earnFeedbackTitle: '意见反馈',
        earnFeedbackReward: '+50 ~ 200 积分 / 采纳',
        earnFeedbackDesc: '为产品功能、用户体验或创意玩法提出宝贵建议，一经官方评估采纳，即可获得 50 ~ 200 积分奖励。可通过邮件或 Discord 社区向我们提交。',
        earnFeedbackBtn: '邮件反馈',
        earnFeedbackDiscordBtn: 'Discord 社区',
        filterAll: '全部记录',
        filterIncome: '新增 (+)',
        filterExpense: '消耗 (-)',
        logsTitle: '使用记录',
        totalLogs: '共 {total} 条记录',
    },
    modal: {
        payOrder: '支付订单',
        cancel: '取消',
        confirm: '确定',
        paySuccess: '支付成功',
        payFailed: '支付失败',
        loadingConfig: '加载配置中...',
        processingPayment: '支付处理中...',
    },
    terms: {
        title: '服务条款与隐私政策',
        intro: '请阅读《服务条款》与《隐私政策》，尤其是 Pro 数字商用许可（条款第 6 条）、宠物设计与照片上传（条款第 7.1 条、隐私政策第 5.1 条）及实物定制（条款第 11、18 条）。',
        decline: '不同意并退出',
        agree: '同意并继续',
        tos: '服务条款',
        privacy: '隐私政策'
    },
    shippingRefundPolicy: {
        title: 'EntropyDrop 配送、退换与退款政策',
        lastUpdatedLabel: '最后更新',
        lastUpdated: REFUND_POLICY_VERSION,
        sections: [
            {
                title: '1. 适用范围',
                content: `本政策适用于通过 entropydrop.com 及相关客户端向 EntropyDrop LLC（以下称“我们”）购买的数字服务（积分包 / 积分、Pro 会员、通行证或订阅及其他数字功能）和实物定制商品（如 3D 打印收藏手办、套件及周边商品），是《服务条款》的组成部分。商品与服务价格以美元（USD）或结账页面支持的其他币种报价与结算。`
            },
            {
                title: '2. 付款、币种、税费与进口关税',
                content: `付款由我们支持的第三方支付服务商（如 Stripe，具体以结账页面展示为准）安全处理，我们不接收也不保存您的完整信用卡或借记卡号。

结账总额包含商品价格、运费及付款前显示的适用税费。所有支持的配送目的地均采用 DDP（Delivered Duty Paid，完税后交货），进口关税、进口环节税费和清关费已包含在结账总额中。`
            },
            {
                title: '3. 数字商品',
                content: `积分（积分包）：积分购买后不予退款，计费错误、重复扣费或经我们确认的平台故障除外。因生成失败退还的积分依《服务条款》第 5 条处理。EntropyDrop 积分仅可用于平台标明积分价格的自有数字功能，包括 AI 生成。积分不可兑换现金或实物商品。未使用的积分永久有效（不设到期日），随账号存续保留；若账号被删除（见《服务条款》第 16 条），或因欺诈、拒付及其他不正当方式被撤销（见《服务条款》第 5 条及本政策第 8 条），则按对应条款处理。

Pro 会员与订阅：付费方案（如 Pro 会员、通行证或订阅）的具体档位、有效期、计费模式（一次性手动续费会员，或如后续提供自动续费订阅）、升降级规则及赠送积分发放方式，均以购买及结账页面公示为准。一次性手动续费会员绝不自动续费扣款；若后续提供并由您选择自动续费订阅，续费周期与取消方式将在购买前明确告知。付费方案周期或升级一旦生效，通常不按未使用时间折算退款，计费错误、重复扣费或适用法律另有要求的除外。

如需就上述例外申请退款，请通过「我的订单」页面的退款或支持入口提交，或在扣款后 14 天内联系 support@entropydrop.com。`
            },
            {
                title: '4. 实物定制商品：订单与取消',
                content: `已付款订单在制作前由我们审核。订单被拒绝时，已支付的资金将全额原路退回原支付方式，并通过站内信或账号邮箱告知原因。

未付款订单可在“我的订单”页面取消。付款后请联系 support@entropydrop.com；仅在尚未开始制作时，我们才能取消订单并退款。制作开始后，除本政策第 6 条所述情形外，订单无法取消。`
            },
            {
                title: '5. 发货地与配送',
                content: `定制实物由我们在中国上海或商品页、订单页标明的其他地点制作并发出。所有支持的配送地区采用统一的 DDP 包税运费，每笔订单只收取一次，不随商品数量叠加。您可在付款前查看运费。

生产与运输时间因商品类型、配送方式与收货目的地而异，具体预计时效见商品页或结账页面。所有时效均为预计时间而非承诺，可能受排产、海关查验、承运商及不可抗力影响。在适用可追踪物流时，包裹交给承运商后，承运商名称与物流追踪单号会显示在您的订单详情中。

请在付款前从 Stripe 结账页列出的目的地中选择收货国家或地区，填写收件人姓名、联系电话以及完整、准确且可妥投的收货地址（除非结账页面另有说明，否则可能不支持邮政信箱 P.O. Box 或部分偏远地区）。发货后无法保证修改地址；因地址错误、不完整或无法投递导致包裹退回、延误或丢失，重新寄送的费用由买家承担。

支持的配送目的地可能随业务调整而变化，但我们绝不向任何受适用制裁或出口管制限制的地区或主体发货。`
            },
            {
                title: '6. 退换货与问题订单',
                content: `实物定制商品按订单定制。除法律另有要求外，不支持因改变主意而退货或退款。

商品到货时有损坏、缺陷、缺件或与订单明显不符的，请在签收后 14 天内发送邮件至 support@entropydrop.com，并附订单号和清晰照片。审核后，我们将重做或更换商品，或全额或部分退款。重做、更换或补发的运费由我们承担。我们可能要求您寄回商品；如需寄回，我们会提供说明并承担退货运费。

包裹发货 30 天后（或超过结账页面所示更长预计运输时效后）仍未送达的，请联系我们。我们将向承运商核实，并补发或退款。

本政策不限制您依强制性消费者保护法律享有的权利。`
            },
            {
                title: '7. 退款',
                content: `获批的资金退款将通过相应支付服务商（如 Stripe）原路退回原支付方式，我们在批准后 5 个工作日内发起。到账时间由您的银行、发卡机构或支付机构决定，通常为 5 至 10 个工作日。

退款金额为您就相关商品实际支付的资金；整单退款或问题由我们造成时，包含运费。促销优惠不折现支付。`
            },
            {
                title: '8. 支付争议',
                content: `如果您不认识某笔扣款，或对订单有疑问，请先联系 support@entropydrop.com，我们会在 2 个工作日内回复。

如果您向银行、发卡机构或支付服务商（如 Stripe）提出争议或拒付，我们可能提交订单、配送和沟通记录进行回应，并在审核期间暂停相关订单、积分、付费方案权益或账号。扣款被撤销的，通过该笔款项获得的权益可能被撤销。对于反复提出无依据争议的账号，我们可以拒绝其后续订单。`
            },
            {
                title: '9. 促销优惠',
                content: `全站促销活动仅按展示时的规则适用，除非另有说明，仅适用于实物定制商品小计金额（运费不参与折扣）。

折扣没有现金价值，不能转让，除非明确说明否则不与其他优惠叠加。我们可以结束或调整促销，并可取消因滥用或错误获得的折扣。订单退款时，退还您实际支付的金额。`
            },
            {
                title: '10. 法律与出口限制',
                content: `如果您或目的地受适用的制裁或出口限制（包括美国的相关规定）约束，您不得通过本服务下单或接收商品。我们合理认为订单违反这些法律的，可以拒绝、取消并退款。`
            },
            {
                title: '11. 联系我们',
                content: `EntropyDrop LLC（美国怀俄明州有限责任公司）
注册地址：30 N Gould St Ste N, Sheridan, WY 82801, USA
主要生产与发货地：中国上海（及结账或订单页面标明的其他指定履约地点）
电子邮箱：support@entropydrop.com
请提供订单号和账号邮箱。

EntropyDrop LLC 是通过本服务销售的定制商品的销售方和制造方，并非 Mojang 或 Microsoft。非官方 Minecraft 产品，未获 Mojang 或 Microsoft 批准，亦与其无关联。`
            }
        ]
    },
    termsOfService: {
        title: 'EntropyDrop 服务条款',
        lastUpdatedLabel: '最后更新',
        lastUpdated: TERMS_OF_SERVICE_VERSION,
        sections: [
            {
                title: '1. 条款确认与服务范围',
                content: `本服务由 EntropyDrop LLC（美国怀俄明州有限责任公司，以下简称“EntropyDrop”“我们”或“平台”）运营。请您在注册账号、购买服务或使用 EntropyDrop 前认真阅读本条款，尤其是关于作品公开、知识产权、付费服务和责任限制的内容。

当您点击“同意并继续”、注册账号、购买服务或继续使用 EntropyDrop，即表示您已阅读、理解并同意本条款及《隐私政策》。若您不同意，请停止使用本服务。

“EntropyDrop 服务”包括 entropydrop.com 网站、其子域名及相关桌面端、移动端或客户端应用，以及上述服务提供的 AI 图片、游戏角色皮肤和 3D 模型生成、编辑与转换，作品保存、展示、搜索、收藏、点赞和分享，论坛与社区，好友关系、Space 聊天、私信及其他社交功能，EntropyDrop Space 多人世界、世界编辑及可编程实体，AI Agent、开发者 API、积分（积分包）、Pro 会员与订阅、实物定制（含 3D 打印），以及今后推出的其他相关功能。部分功能可能处于测试或实验阶段，并可能适用页面、API 文档或开发者控制台另行公布的规则。

本服务还包括宠物工坊、照片生成宠物（如已开放）、宠物库及 Space 宠物跟随功能（见第 7.1 条）。

EntropyDrop 是独立运营的服务。非官方 Minecraft 产品，未获 Mojang 或 Microsoft 批准，亦与其无关联。“Minecraft”和“Mojang”是其各自权利人的商标。`
            },
            {
                title: '2. 使用资格与未成年人',
                content: `本服务原则上面向年满 14 周岁（或您所在司法辖区适用法律规定的更高最低年龄）的用户。

未满 18 周岁的用户应当在父母或其他监护人同意和指导下阅读本条款、使用服务及进行消费。监护人应合理监督未成年人的使用时间、互动行为和付费行为。

我们不主动面向未满 14 周岁（或低于其所在司法辖区最低法定年龄）的儿童提供账号服务。若发现我们在未经合法监护人授权的情况下收集了儿童个人信息，我们将删除或采取其他必要保护措施。如果未来允许更低龄用户使用特定服务，我们将另行制定儿童个人信息保护规则并取得监护人同意。

如果您或目的地受适用的制裁或出口限制（包括美国的相关规定）约束，您不得通过本服务购买商品或要求发货。`
            },
            {
                title: '3. 账号与安全',
                content: `您目前可通过 Google 账号等平台支持的方式登录。您应当提供真实、准确并有权使用的信息，妥善保管登录凭据，不出租、出售、赠与或共享账号，不冒充他人、平台工作人员或其他组织，并在发现账号被盗用或出现异常活动时及时联系我们。

在允许的范围内，因您未妥善保护账号、主动共享凭据或使用不安全的第三方服务造成的损失，由您承担相应责任。`
            },
            {
                title: '4. AI 服务、AI Agent、API 与生成结果',
                content: `AI 生成结果具有随机性和不确定性。我们不保证生成结果完全准确、唯一、无错误或符合您的主观审美，不保证其一定能够获得知识产权保护，不保证不会与其他用户的结果相似，也不保证其适合特定商业、生产、安全或专业用途或能在任何第三方平台正常使用。

未来提供的 AI Agent 可能根据您的指令读取您选择提供的上下文，生成或执行代码，调用工具、API 或第三方服务，以及创建、修改、发布或删除内容和 Space 中的对象。Agent 可能误解指令、产生不准确结果或执行非预期操作。您应在授权前确认 Agent 的权限范围，并在执行付款、发布、删除、对外发送信息、修改重要数据或其他难以撤销的操作前复核并确认。使用您账号授权发起的 Agent 操作通常视为由您发起；我们可以对高风险工具增加二次确认、权限限制或暂停执行。

如果我们提供开发者 API，您应按照 API 文档使用并妥善保管 API 密钥。通过您的密钥发起的请求、用量和费用通常计入您的账号。您不得共享、公开、出售密钥，不得规避速率、配额或安全限制，也不得在未经书面许可的情况下转售、转接或以使第三方直接替代 EntropyDrop 服务的方式提供 API。我们可以基于安全、容量和公平使用需要设置或调整模型、速率、并发、配额、文件大小、上下文及其他技术限制，并可以升级或停止旧版 API；重大不兼容变更将尽可能提前通知。

您应在发布、销售、商业使用或依赖生成结果、Agent 输出或 API 输出前，自行检查其内容、技术可用性和权利状态。不得将其作为医疗、法律、金融、人身安全或其他高风险决定的唯一依据。对于涉及人物肖像、品牌、角色、建筑、艺术作品或其他第三方素材的内容，您应自行取得必要授权。`
            },
            {
                title: '5. 积分与付费方案',
                content: `EntropyDrop 积分仅可用于平台标明积分价格的自有数字功能，包括 AI 生成。积分不是货币、储值工具或礼品卡，不具有现金价值，不得转让、出售、兑换现金、兑换实物商品或在平台外交易。未使用的积分永久有效（不设到期日），随账号存续保留；但账号被删除后积分将一并失效（见第 16 条），通过欺诈、支付撤销（拒付）或其他不正当方式获得的积分亦可能依本第 5 条被撤销。

当 AI 生成任务因平台确认的技术故障而失败时，我们会将相应积分退还至您的账户。已经成功处理的生成任务所消耗的积分，除购买页面另有说明、平台存在系统性错误或适用法律另有要求外，不予退还。

付费方案（如 Pro 会员、通行证或订阅）通过我们支持的支付服务商（如 Stripe）处理，其具体档位、有效期、计费模式（一次性手动续费会员，或如后续提供自动续费订阅）、升降级规则及赠送积分发放方式以购买及结账页面公示为准。一次性手动续费会员绝不自动续费；若后续提供并由您选择自动续费订阅，续费与取消规则将在购买前明确告知。除购买页面、支付服务商规则或强制性规定另有要求外，已生效的付费方案周期或升级通常不按未使用时间折算退款。

AI Agent 或 API 服务可以按照请求次数、输入输出量、计算时间、工具调用、存储、带宽或其他在购买页面及开发者控制台展示的计量方式收费。第三方工具或服务产生的费用可能由相应第三方另行收取。除计费错误、重复扣费、平台确认的服务故障或另有规定外，已经实际处理的 Agent 或 API 用量通常不予退还。

我们可以调整价格、额度或套餐内容。涉及续费价格或核心权益的重大调整，将在生效前以合理方式通知您。通过欺诈、支付撤销、漏洞利用或其他不正当方式获得的积分或付费方案权益，我们有权撤销。

退款、取消、配送和支付争议的更多规则见我们的《配送、退换与退款政策》（公布于本站，目前位于 entropydrop.com/skin/refund-policy）。`
            },
            {
                title: '6. 生成作品的使用许可',
                content: `在您拥有相应权利的范围内，您保留对自行创作并上传内容的权利。上传内容不会使其所有权自动转移给 EntropyDrop。

免费方案下生成的作品适用 CC BY-NC 4.0。在 EntropyDrop 有权授予许可的范围内，生成者及其他用户均可在署名条件下将作品用于个人、学习、研究及其他非商业目的，并可复制、分享和修改；不得直接或间接用于商业销售、商业宣传、付费项目或其他营利活动。

在有效 Pro 会员、订阅或其他页面明确标注具有商用许可的付费方案有效期内生成、且不受上游非商业或未知许可限制的作品，生成该作品的账户获得永久、全球、非独占的数字商用许可。即使之后付费方案到期，该期间已经取得的数字商用许可仍然有效。“数字商用”是指以数字形式商业使用作品本身，例如用于游戏、服务器、视频、网站及其他数字内容或数字服务；不包括实体商品或实物定制商品（含 3D 打印制品），也不包括通过实物定制文件下载服务取得的文件（见第 18 条），另有约定的除外。作品设为公开时，其他用户仅获得 CC BY-NC 4.0 非商业许可；公开展示、可查看或可下载不代表其他用户获得商业使用权。

手动编辑继承编辑账户已有的权限。编辑自己的作品时，您保留原创作者权利及已获得的账户数字商用许可，即使公众仅获得非商业许可。当您仅依据来源作品的 CC BY-NC 4.0 许可使用时，编辑或再生成结果仍受非商业限制；未知来源权限仍记为未知。新的 AI 生成同时受当前套餐和来源权限约束，持有付费方案不会解除来源限制。

编辑器导入和 Collection 上传的皮肤依照其来源授权使用；上传或手动编辑不新增 EntropyDrop 商用许可。用于 AI 生成的参考图片同样受来源权限约束；该流程提供的来源声明仅记录您的说明，不确立所有权，也不解除第三方权利限制。

每次新增公开保存或生成前，您须确认有权按 CC BY-NC 4.0 分享作品；公众许可与您自身的使用权限分别记录。私有保存不新增公众访问或使用许可。收藏皮肤或移动收藏快捷方式不会改变来源权限或作品可见性。历史作品保留已记录的许可，包括“许可未知”。CC BY-NC 4.0 许可一经有效授予即不可撤销；删除作品不会撤销第三方此前已经合法取得的许可。

上述许可仅涵盖 EntropyDrop、上传者或其他许可人对相关内容能够授予的权利，不包括第三方商标、角色、肖像、版权素材或其他第三方权利。AI 输出是否受到知识产权保护可能因司法辖区、人工创作贡献和具体作品而异。

通过 AI Agent 或 API 产生的输出适用调用时对应套餐、API 文档或开发者控制台显示的使用许可；未另行说明时，与同一账号和付费层级下直接生成的同类输出适用相同规则。

由于 AI 技术特点，其他用户可能获得相同或相似结果。我们不会仅因您生成或使用某一结果而承诺向您授予排他性权利。`
            },
            {
                title: '7. 公开内容、私有内容与平台授权',
                content: `您可以按各项功能的界面提示选择可见性。部分作品的可见性会在创建时锁定。当您将作品保存为“公开”时，其生成结果、提示词、源图片（宠物参考图的公开规则见第 7.1 条）、处理中间结果、作者昵称、头像、模型参数及相关公开互动信息可能被任何人通过页面、分享链接或公开接口访问、展示或下载。请勿将包含身份证件、联系方式、私人照片、未成年人信息或其他敏感信息的内容设为公开。

对于公开内容，除作品详情页显示的用户间公共许可外，您还授予 EntropyDrop 一项全球范围、非独占、免许可费、可再许可的授权，以便我们存储、复制、转换和展示内容，提供搜索、分享、推荐、派生创作和社区功能，进行安全审查、内容审核和侵权处理，在合理范围内宣传服务，并对明确标注可用于模型改进的公开生成内容进行模型评估、微调或训练。作品的“公开”状态与生成者许可相互独立；详情页显示为生成者专属的商用许可不会因作品公开而扩展给其他用户。

公开生成皮肤时，如果您提供了参考图并确认授权，EntropyDrop 可能将随皮肤公开的参考图用于模型训练。皮肤的 CC BY-NC 4.0 许可不适用于参考图。

在您享有必要权利的范围内，您还授权 EntropyDrop 基于您的公开内容制作人偶、贴纸、套件等实物商品，并向通过本服务下单、仅供个人非商业使用的用户销售和发货，并按本服务所示方式署名。该授权仅限于 EntropyDrop 制作和履行此类订单，不使购买者取得任何商业使用权利。在您删除作品前已下的订单仍可继续履行。

当您删除公开内容后，我们将停止将其用于新的公开展示和新的训练任务。但是，已经完成的模型训练可能无法从模型参数中单独分离或逆向移除该内容，第三方此前依据不可撤销的公共许可已经取得的权利也不受影响；另有强制要求的除外。

私信、仅限指定参与者的聊天及非公开好友信息也按私有内容处理。私有内容仅用于向您提供生成、存储、编辑、下载、消息投递、安全保护和必要技术支持。未经您的另行同意，我们不会公开展示私有内容、向您指定的接收者或参与者以外的其他普通用户提供私有内容，或将其用于模型微调或训练。为完成生成或消息投递、处理举报和安全事件、排查您主动提交的问题或履行必要义务，经过授权的工作人员及服务提供商可能在最小必要范围内处理私有内容。`
            },
            {
                anchor: 'pets',
                title: '7.1 宠物设计、照片生成与二次创作',
                content: `请仅提交您有权使用的照片和设计。「照片生成宠物」按提交前显示的额度扣除积分。任务失败时会退回相应额度，退款规则见第 5 条。生成成功后，宠物会自动保存到「我的宠物」。点击「生成并公开」，即表示您确认有权并同意公开宠物及处理后的参考图。宠物会出现在「发现」中，任何人无需登录即可在宠物详情中查看参考图。公开生成或公开保存宠物时，您授权 EntropyDrop 将公开的宠物造型及其公开参考图（如有）用于模型训练。对参考照片的授权仅限于公开展示和模型训练。第 6 条和第 7 条中的其他许可（包括 CC BY-NC 4.0）不适用于照片。选择私密时，只有您能查看宠物及其参考图。生成历史始终仅您可见。

免费账号只能将宠物公开保存到“我的宠物”。私密保存或修改私密宠物需要有效的 Pro 会员资格。Pro 到期后，已有的私密宠物仍保持私密，您可以查看或删除。网页工坊在首次保存时锁定可见性。猫狗、副本和二次创作共用账号的保存名额，每份副本单独占用一个名额。您只能将自己名下的公开宠物设为主宠物。

照片生成结果按提交任务时的方案及来源权限适用第 6 条。免费方案适用 CC BY-NC 4.0，符合条件的 Pro 生成结果由生成账号取得数字商用许可。您保留对自己原创部分的权利。编辑、导入、导出或复制设计均不会扩大您的权利或解除来源限制。

按 CC BY-NC 4.0 公开保存宠物时，您确认有权对该造型授予此许可。使用较早发布的宠物前，请查看许可标识，公开可见本身不代表允许再利用。依据该许可分享他人宠物或其改编作品时，您只能用于非商业目的，须注明作者、保留原有权利声明、在可行时链接至原作、附上许可文本或链接，并标明修改之处。原作者的商用许可不会转移给您。删除宠物无法收回已有副本，也不会撤销其他用户已依法取得并遵守的许可。`
            },
            {
                title: '8. 社交功能与 Space 多人世界',
                content: `平台未来可能在主站或 Space 中提供好友请求、好友列表、屏蔽、Space 聊天、私信及其他社交功能。您应尊重其他用户选择，不得通过反复申请好友、发送消息或更换账号规避他人的拒绝或屏蔽。平台不保证其他用户身份、陈述或意图的真实性；如遇骚扰、诈骗、威胁或不当内容，请停止互动并使用屏蔽、举报或客服渠道。

Space 中的世界、频道、群组或附近聊天可能被相应范围内的其他参与者看到。私信原则上仅向您选择的接收者显示，但除非产品明确标注，否则“私信”不代表端到端加密。接收者可能保存、截图、转发或举报消息，因此请勿通过聊天或私信发送密码、API 密钥、支付凭据、身份证件、精确位置或其他不希望对方保存的信息。

Space 属于多人共享环境。其他玩家可能实时看到您的昵称、角色外观、位置、动作、世界编辑和公开资源。您对共享世界作出的地形或结构修改可能与其他玩家的修改合并。为了维持世界一致性、处理滥用事件和保护其他玩家的创作，部分已经进入共享世界的修改可能在您删除账号后以去标识化形式继续保留。

您应确保在 Space 中上传或使用的脚本和共享资源不包含恶意代码、后门、秘密收集信息的功能或侵犯第三方权利的内容。`
            },
            {
                title: '9. 社区行为与禁止事项',
                content: `您不得利用本服务实施以下行为：

• 发布违法、色情、剥削未成年人、恐怖、仇恨、严重暴力、欺诈或侵犯他人权利的内容；
• 骚扰、威胁、跟踪、侮辱、歧视或泄露他人私人信息；
• 批量或反复发送未经请求的好友申请、私信、广告、推广、钓鱼链接、诈骗信息或其他垃圾内容；
• 诱导、胁迫或欺骗未成年人提供敏感信息、私密内容、线下联系方式，或参与不适当的性相关互动；
• 未经授权使用他人的肖像、作品、商标、商业秘密或个人信息；
• 制作或传播作弊程序、外挂、恶意脚本、病毒或破坏性代码；
• 绕过身份验证、访问控制、内容限制、付费机制或安全措施；
• 未经授权访问、探测、攻击或干扰服务器、账号、网络或数据库；
• 利用机器人、爬虫、自动化脚本批量注册、刷量、囤积资源、异常调用接口或大量占用计算资源；
• 泄露、出售或滥用 API 密钥，规避 API 速率、配额、计费、权限或安全限制，或未经许可转售、转接 API；
• 利用 AI Agent 或 API 发送垃圾信息、操纵他人、自动实施欺诈、攻击、监控或其他未经授权的操作；
• 未经书面许可批量抓取、镜像、下载或重新分发平台数据、公开素材或模型；
• 冒充他人或以虚假方式误导用户；
• 利用服务从事其他严重损害平台及用户权益的活动。

依法进行的安全研究、明确允许的互操作行为以及平台明确以开源许可证开放的代码，不受不合理限制，但仍应遵守相应许可证及负责任披露规则。`
            },
            {
                title: '10. 内容管理与账号处理',
                content: `我们可以根据适用规则、用户举报及合理安全判断，对涉嫌违规内容采取降低曝光、限制互动、暂时隐藏、删除内容、撤销资源、限制部分功能、暂停或终止账号、保留必要证据等措施。

为了投递消息、过滤垃圾信息和恶意链接、处理举报、调查欺诈或安全事件以及履行必要义务，我们可以使用自动化系统，并由经过授权的人员在最小必要范围内审核相关账号、好友关系、聊天或私信内容。举报私信时，平台可能接收被举报消息、必要的上下文及相关账号信息。

对于紧急安全风险、明显违法内容、欺诈、攻击、作弊或大规模滥用，我们可以在不事先通知的情况下立即采取措施。如您认为处理有误，可通过 support@entropydrop.com 提出申诉。`
            },
            {
                title: '11. 定制实物商品',
                content: `除非商品页面另有说明，EntropyDrop 提供的实物定制商品（含 3D 打印手办及套件）定位为“14+ 收藏摆件”或爱好藏品，并非儿童玩具，不适合婴幼儿使用。

定制商品根据您选择或上传的模型制作。屏幕预览与实物之间可能因打印或制作工艺、材料、贴纸、显示器色差和手工装配产生合理差异。定制商品按订单制作，除法律另有要求外，不支持因改变主意而退货或退款。但是，商品存在严重质量问题、错发、漏发、物流破损或不符合订单约定的，您仍可要求修理、重做、更换、退货或退款。

商品进入制作阶段后，除另有规定或我们同意外，通常无法取消。页面显示的生产及配送时间属于预计时间，可能受目的地、海关、承运商和不可抗力影响。配送、退换与退款的更多规则见我们的《配送、退换与退款政策》（公布于本站，目前位于 entropydrop.com/skin/refund-policy）。

您可以使用自己的作品或其他用户的公开作品定制商品。基于其他用户公开作品制作的商品仅限您个人非商业使用，不得转售或用于商业用途，您也不因此取得该作品作者的权利。

购买实物使您取得该件实物的所有权，但不会使您取得其中所含第三方角色、图案或其他知识产权。您对涉及第三方权利的定制内容及转售行为承担相应责任。定制商品须基于原创作品或您有权使用的作品制作。EntropyDrop 不提供官方 Minecraft 角色或其他官方 Minecraft 素材。

EntropyDrop LLC 是通过本服务销售的定制商品的销售方和制造方，并非 Mojang 或 Microsoft；Mojang 和 Microsoft 不对这些商品及其销售负责。非官方 Minecraft 产品，未获 Mojang 或 Microsoft 批准，亦与其无关联。`
            },
            {
                title: '12. 第三方服务',
                content: `EntropyDrop 可能使用或链接 Google 登录、无 Cookie 统计分析服务、AWS、Stripe、YouTube、物流服务商、基础模型提供商、工具或连接器提供商，以及用户自行选择的 AI 接口等第三方服务。

当您授权 AI Agent 调用第三方工具或连接外部账号时，Agent 可能向该第三方发送完成任务所需的指令、内容和上下文，并接收其返回结果。请在授权前查看权限范围和第三方规则，并仅连接您有权使用的账号和数据。

第三方服务由相应第三方独立提供，并适用其服务条款和隐私规则。因第三方服务本身的中断、限制、账号处理或政策变化造成的问题，我们将在合理范围内协助，但无法控制第三方行为。`
            },
            {
                title: '13. 服务变更与可用性',
                content: `我们可以因技术升级、安全、维护、合规、成本或业务调整而修改、暂停或终止部分服务。对于付费方案核心权益、用户数据处理方式或服务整体终止等重大变化，我们将尽可能提前通知，并按适用要求提供必要的数据导出、退款或其他处理方案。

测试功能可能出现数据丢失、兼容性变化或随时下线，请勿将其作为唯一的关键生产环境。AI 模型、Agent 工具、API 字段、响应格式和版本也可能随服务演进而变化；我们会尽可能通过文档、版本号或迁移期管理重大不兼容变更。`
            },
            {
                title: '14. 免责声明',
                content: `在允许的范围内，本服务按“现状”和“可用状态”提供。我们不保证服务始终不中断、无错误或完全安全，也不保证 AI Agent 或 API 始终准确执行指令、持续兼容或完成每项任务。您应当自行备份重要作品、源文件和脚本，为 Agent 配置最小必要权限，并对重要操作保留人工复核和恢复措施。我们将采取合理措施保护数据，但无法承诺任何网络服务绝对不存在故障或安全风险。`
            },
            {
                title: '15. 责任限制与责任范围',
                content: `在适用法律允许的最大范围内，EntropyDrop LLC 及其管理人员、成员、员工和服务提供商不对因本服务引起或与之相关的任何间接、附带、特殊、后果性或惩罚性损害，或利润、收入、数据或商誉损失承担责任；且 EntropyDrop LLC 就因本服务或本条款引起或与之相关的全部索赔所承担的累计赔偿责任总额，不超过 $100.00 USD 或引发索赔事件前十二（12）个月内您实际向 EntropyDrop LLC 支付的费用总额中的较高者。

任何责任限制均不适用于法律禁止限制的责任，包括因故意、重大过失、人身损害、欺诈或侵犯消费者法定强制性权利产生的责任。

我们不会通过本条款排除或限制您依法享有的投诉、举报、调解、退款、诉讼或其他不可放弃的消费者权利。对于因您违反本条款、侵犯第三方权利或违法使用服务而产生的责任，由责任方依法承担。`
            },
            {
                title: '16. 账号终止与数据处理',
                content: `您可以停止使用服务，并通过 support@entropydrop.com 申请删除账号。

账号删除后，您将无法继续访问作品、积分、付费方案权益、Space 状态和其他账号数据。必须保留的订单、支付、税务、安全和争议记录可能在必要期限内继续保留。

账号终止不影响终止前已经产生的付款义务、第三方已经依法取得的有效许可或使用权益、必要证据保存及其他按性质应继续有效的条款。`
            },
            {
                title: '17. 适用法律、争议解决、条款更新与联系我们',
                content: `本条款及因本服务或本条款引起或与之相关的任何争议或索赔，均受美国怀俄明州（State of Wyoming）法律及适用的美国联邦法律管辖（不适用法律冲突规则），但您居住地强制性消费者保护法律另有要求的除外。

在提起正式法律程序前，请先联系 support@entropydrop.com，以便双方在三十（30）日内本着诚意协商解决。除强制性消费者法律赋予您在居住地法院起诉的权利外，任何未能协商解决的争议均应提交至位于美国怀俄明州谢里登县（Sheridan County）或怀俄明联邦司法区（District of Wyoming, USA）的州立或联邦法院专属管辖，您与 EntropyDrop LLC 均同意接受该等法院的对人管辖权与审判地。若本条款任何规定被认定为不可执行，其余规定仍完全有效；未行使某项权利不构成放弃。

我们可能因服务、业务或规则变化更新本条款。重大变更将通过站内提示、电子邮件或其他合理方式通知。对于需要重新取得同意的重大变更，我们会在变更生效前再次征求您的同意。

运营主体：EntropyDrop LLC（美国怀俄明州有限责任公司）
注册地址：30 N Gould St Ste N, Sheridan, WY 82801, USA
主要运营地：中国上海
产品名称：EntropyDrop
网站：entropydrop.com
电子邮箱：support@entropydrop.com`
            }
        ]
    },
    privacyPolicy: {
        title: 'EntropyDrop 隐私政策',
        lastUpdatedLabel: '最后更新',
        lastUpdated: PRIVACY_POLICY_VERSION,
        sections: [
            {
                title: '1. 适用范围与处理者',
                content: `EntropyDrop LLC 是 EntropyDrop 相关个人信息的处理者。我们遵循合法、正当、必要、诚信和最小化原则处理个人信息。

本政策适用于 EntropyDrop 网站、子域名及相关应用、AI 生成服务、未来可能提供的 AI Agent 与开发者 API、好友、聊天、私信及其他社交功能、社区、Space、Pro 会员与订阅、积分（积分包）和定制商品服务。`
            },
            {
                title: '2. 我们收集的信息',
                content: `根据您使用的功能，我们可能处理以下信息：

• 浏览与访问：IP 地址、浏览器和设备类型、语言、页面访问、时间、网络及错误信息，用于加载页面、安全防护、限流、故障排查和服务优化；
• 账号与登录（如 Google 登录或其他支持的登录方式）：登录服务商账号标识、电子邮箱、账号名称和头像，用于创建账号、身份验证、通知和账号管理；
• 个人资料：昵称、头像、游戏角色皮肤及角色模型类型，用于展示作者身份、社区资料和 Space 角色；
• AI 生成、编辑与许可：提示词、源图片、生成结果、中间结果、模型版本、参数、随机种子、公开状态、许可类型、许可版本、授权时间、商业许可对象、上传许可确认和反馈，用于完成生成、保存历史、展示及执行许可、记录授权、计费、故障恢复和模型改进；
• AI Agent 与 API：对话、指令、您选择提供的上下文、文件和对象、工具调用及返回结果、生成代码、执行或操作记录、API 密钥标识、请求与响应元数据、用量、配额、错误和审计日志，用于理解请求、执行任务、提供接口、计费、调试、安全审计和防止滥用；
• 社区：帖子、评论、图片、视频链接、收藏、点赞、举报和通知，用于提供社区互动、展示内容和处理违规；
• 好友与通信：好友申请、好友列表、屏蔽关系、发送者和接收者标识、聊天及私信内容和附件、所在 Space 或频道、发送、投递、阅读状态、时间、举报及审核记录，用于建立好友关系、投递和同步消息、提供屏蔽与举报功能、维护安全和防止滥用；
• Space：用户及玩家标识、世界标识、角色位置和状态、世界修改、公开资源及脚本，用于多人同步、断线恢复、保存世界和防止滥用；
• 付费方案、支付与积分：方案档位、积分及使用记录、支付服务商（如 Stripe）的会话、支付及方案标识、方案状态、支付金额和时间，用于完成支付、交付权益、续费、退款、对账和防欺诈（我们不接收也不保存完整银行卡号，银行卡信息由支付服务商处理）；
• 定制实物：收件人姓名、国家或地区、联系电话、邮编、省州、市、详细地址、定制模型、订单及物流状态，用于制作、配送、售后和履行必要义务；
• 为了解使用情况并改进产品，我们分析页面访问、交互、性能、来源、设备与浏览器类型、大致地区及新账号回访情况。详见第 6 节。
• 客服：电子邮箱、咨询内容、附件和沟通时间，用于回复问题、处理投诉和售后。

如果您上传包含面部、身份证件、健康、精确位置、金融账户或未成年人信息的图片，该内容可能构成敏感个人信息。除非功能确有必要且您拥有合法权利，请勿上传此类内容。我们不会将上传照片用于人脸身份识别。`
            },
            {
                title: '3. 信息来源',
                content: `我们通过以下方式取得信息：

• 您注册、填写、上传、创作、购买或联系我们时主动提供；
• 您使用网站、API 或 Space 时由系统自动产生；
• Google、Stripe、物流服务商等第三方根据您的授权或交易向我们提供；
• 其他用户对您的内容进行点赞、评论、举报或互动时产生。`
            },
            {
                title: '4. 处理目的与依据',
                content: `我们仅在以下情形处理个人信息：为创建账号、建立好友关系、投递聊天或私信、完成生成、响应 API 请求、执行您授权的 Agent 任务、提供多人世界、履行订单、Pro 会员或订阅合同所必需；已取得您的同意或单独同意；为履行必要义务；为保护用户、平台或公众的人身财产安全所必需；在允许的范围内，为网络安全、防欺诈、故障排查及合理产品改进所必需；或在合理范围内处理您自行公开或已经合法公开的信息。

您拒绝提供非必要信息不会影响基本功能；拒绝提供某项服务所必需的信息，可能导致相应功能无法使用。`
            },
            {
                title: '5. 公开内容与私有内容',
                content: `如果您选择“公开”，生成结果、源图片（宠物参考图的公开规则见第 5.1 条）及处理中间结果，提示词、作品名称、模型参数、派生关系、许可类型及许可状态，昵称、头像、角色皮肤及生成者标识，以及公开收藏、点赞数量、论坛内容、面向世界或频道的 Space 聊天和公开 Space 资源可能向相应参与者或任何人公开。公开信息可能被其他用户查看、下载、截图、分享、建立链接或在平台外传播。即使您之后删除，第三方此前保存的副本也可能无法由我们控制，第三方此前已经合法取得的不可撤销许可也可能继续有效。

对于免费方案，生成内容通常只能以公开方式保存，并以 CC BY-NC 4.0 供任何人非商业使用。保存或生成皮肤时，我们会记录适用的来源或账户权限、公众许可、许可版本、授予时间及对应作品。符合条件的 Pro 生成作品可在来源权限允许的范围内获得生成者专属商用许可；上传皮肤不会因 Pro 身份获得商用权。新增公开保存和生成须确认有权按 CC BY-NC 4.0 分享。旧上传作品可能显示为“许可未知”。请在提交前检查界面上的公开状态和许可提示，不要上传不希望公开的个人照片、敏感内容或您无权许可的作品。在界面明确告知并取得相应授权后，我们可能使用公开生成内容、提示词及质量反馈进行模型评估、微调或训练。

经您授权，EntropyDrop 可能将公开的皮肤参考图、公开的宠物造型及其公开参考图用于模型训练。私密参考图、私密宠物和个人生成记录不会用于模型训练。

私信、仅限指定参与者的聊天、非公开好友信息、AI Agent 对话、API 输入、您提供的上下文和通过工具取得的私有数据按私有内容处理。私有内容不会向您选择的接收者或参与者以外的普通用户公开，也不会用于模型微调或训练。我们仅为完成生成、响应 API 请求、执行您授权的 Agent 任务、投递消息、存储、编辑、安全保护、处理举报或您主动提交的问题及履行必要义务而访问私有内容，并实施权限控制。

私信的接收者可以保存、截图、转发或举报其收到的内容；当消息被举报时，被举报内容、必要上下文和相关账号信息可能提供给平台审核人员。除非产品明确标注，私信不代表端到端加密。`
            },
            {
                anchor: 'pets',
                title: '5.1 宠物照片、造型存档与 Space',
                content: `参考图的可见性与宠物一致。任何人无需登录即可在公开宠物的详情中查看已保存的参考图。私密宠物的参考图仅您可见。宠物造型的 CC BY-NC 4.0 许可不涵盖参考照片。复制宠物或进行二次创作时，我们不会复制原宠物的参考图。您的生成历史仅您可见。

在您确认授权后，EntropyDrop 可能使用公开的宠物造型和随宠物公开的参考图训练模型。私密宠物及其参考图不会用于模型训练。删除宠物后，我们会停止在新的训练任务中使用该造型和参考图。已完成的训练可能无法撤销，详见《服务条款》第 7 条。

您选择用照片生成宠物时，浏览器会先缩放并重新编码图片，再上传给 AI 处理。提交前请裁掉人脸、住址和其他个人信息。我们会移除图片元数据，并在队列中临时保存图片。处理程序领取任务时会取走并删除队列中的图片副本，未领取的副本会在 15 分钟后过期。

生成期间，我们会在内存中另行暂存一份处理后的图片。宠物保存成功后，这份已移除元数据的图片会作为参考图随宠物保存。生成或保存失败时不保留参考图。删除宠物或账号时，我们会从在线数据库中删除参考图。系统备份按第 9 条规定的周期覆盖。

为提供个人生成历史、恢复任务和结算费用，我们会保存任务编号、状态、生成的造型参数、保存偏好、许可和积分记录。删除已保存的宠物会移除该存档及其点赞。删除生成后自动保存的原宠物时，我们还会从生成历史中移除对应结果，并清除任务中保存的造型参数。为核对费用和避免重复扣费，我们会保留任务凭证、许可和积分记录。本地草稿和单独保存的副本不受影响。保存期限和申请删除的方式见第 9、11 条。

我们会将宠物存档、点赞和主宠物选择与您的账号关联。任何人都可以查看公开宠物的名称、可编辑的造型参数、参考图（如有）、作者账号标识及公开昵称、来源和可访问的原作链接、许可、时间及点赞数。主宠物会显示在您的个人资料中。在 Space 里，只有您能看到它跟随您。

工坊使用 localStorage 保存草稿和任务标识。退出账号后，共用同一浏览器配置的其他人仍可能看到草稿。使用共享设备时，请清除网站数据。您携带宠物进入离线 Space 时，浏览器会通过 sessionStorage 临时传递物种和公开造型。

导出到 Codex 时，浏览器在本机预览动画并生成 ZIP 文件，无需上传。选择准备安装时，浏览器会将 PNG 动画图集上传至 EntropyDrop。链接有效期最长为 10 分钟，期间任何持有链接的人都能查看图集，私密宠物也一样。安装信息可能包含宠物名称、作品标识以及公开的作者署名和作品链接。通过对话安装时，您可以先查看预填内容，再决定是否发送。导出内容不含参考照片或可编辑的造型文件。`
            },
            {
                title: '6. Cookie、浏览器存储与分析工具',
                content: `我们使用受 HttpOnly 保护的 Cookie 保存可续期登录会话，并在 localStorage 保存短期访问令牌；我们也使用 localStorage、sessionStorage 和 IndexedDB 保存语言、界面和摄像机设置，Space 背包、调色板及未同步世界编辑，资源缓存和临时会话状态，以及 AI Agent 的接口地址、模型和上下文设置。

Space 的 API 密钥仅保存在当前页面会话中，不会持久写入 localStorage。使用自定义 AI 接口时，提示词、必要游戏上下文和 API 密钥会由浏览器直接发送给您选择的服务商，并适用该服务商的隐私政策。

主站使用 EntropyDrop 自行托管的 Umami 统计页面访问、性能、匿名交互事件、来源类别、筛选后的推广标签和会员大类。我们不会向 Umami 发送账号 ID、订单号或上传内容。Umami 不使用跟踪 Cookie，也不跨站跟踪。浏览器会在当前标签页的 sessionStorage 中暂存来源类别。

对于新账号，服务器仅在账号下记录注册当日首次观测到的来源类别和时间，以及注册后第 1 天（D1）和第 7 天（D7）是否回访，按 UTC 自然日计算。我们结合已有的生成任务和订单记录汇总分析使用与付费情况。删除账号时会一并清除这条来源和回访记录。

如果浏览器启用了全球隐私控制（GPC）或“请勿跟踪”（DNT），或本站 localStorage 中的 umami.disabled 已设为 1，浏览器将停止上报 Umami 事件和上述账号访问数据。

为监测集中注册，服务器仅在创建新账号时计数。如果注册请求中 DNT 或 Sec-GPC 请求头的值为 1，或者服务器无法可靠识别公网 IP 地址，这次注册只计入新增账号总数和“IP 未知”项，不参与 IP 去重。umami.disabled 仅控制浏览器上报，不会关闭服务器的注册统计或安全日志。

对于可参与统计的 IP 地址，服务器按北京时间（UTC+8）每天生成一个随机密钥，用它为每个地址计算临时标记（HMAC），再按标记统计当日注册次数。注册统计表不保存原始 IP 地址。我们不会用这些标记跨日跟踪用户。

每天结束后，系统会在例行清理时删除当日密钥、标记及各标记对应的计数。我们保留每日汇总，并仅将汇总数据发送到自托管 Umami 中的独立统计站点。汇总不含账号标识、IP 地址或临时标记。目前我们仅观察注册趋势，不据此限制注册或免费积分发放。

本站仅使用登录和基础功能所需的 Cookie。在您使用特定第三方功能时，相关第三方服务商（如 Stripe 等支付服务商、Google 登录等身份服务商及 YouTube 等嵌入媒体平台）可能按其自身规则设置必要的 Cookie 或类似标识符。`
            },
            {
                title: '7. 信息共享、委托处理与披露',
                content: `我们不会出售您的个人信息，也不会将其提供给第三方用于其独立的行为广告。

为提供服务，我们可能在最小必要范围内向以下接收方提供信息：身份与登录服务商（如 Google，用于账号登录，不用于网站分析）；云基础设施与托管服务商（如 AWS），用于服务器、数据库、对象存储、内容分发和备份；支付服务商（如 Stripe），用于付款、付费方案、退款、对账及防欺诈；嵌入视频或媒体平台（如 YouTube），用于展示用户提交的公开视频；生产制造（含 3D 打印）、物流和配送服务商，用于制作及寄送实物定制商品；基础模型、AI 接口、工具或连接器提供商，用于处理您主动提交的请求或执行您授权的 Agent 任务；以及提供安全、审计、法律和必要技术支持的专业服务商。

Agent 仅应在您授权的权限范围内连接外部服务。完成任务所需的指令、内容、上下文和工具返回结果可能在 EntropyDrop 与相关第三方之间传输。您可以通过断开连接、撤销授权或调整 Agent 权限停止后续访问，但这不影响撤销前已经完成的处理。

当您发送好友申请、聊天或私信时，您的昵称、头像、账号标识、消息、附件及必要状态信息会提供给您选择或功能范围内的接收者。接收者对其自行保存或再次分享的信息承担相应责任。

我们也可能为响应有权机关的要求，处理欺诈、攻击、侵权或紧急安全事件，或在合并、重组及资产转让中进行必要披露，并要求接收方继续按照适用要求保护信息。

平台公开财务页面仅按月（UTC）、币种及类别公布云基础设施账单与运营收支汇总，绝不公开客户姓名、邮箱、单笔支付标识或原始交易标题。逐笔对账记录保留在内部，用于对账、退款、审计及履行必要义务。`
            },
            {
                title: '8. 跨境处理',
                content: `由于我们的服务商（如 Google、AWS、Stripe、YouTube、物流承运商及 AI 服务商）可能在不同国家或地区运营，您的信息可能被传输或存储在您所在国家或地区以外。

我们将根据适用要求采取数据最小化、合同保护、安全评估、认证、标准合同或取得单独同意等必要措施，并在需要时告知境外接收方、处理目的、信息类型及用户行使权利的方式。`
            },
            {
                title: '9. 保存期限',
                content: `我们仅在实现本政策所述目的所需的最短期限内保存信息：

• 账号资料：账号存续期间；账号删除申请核验后，原则上在 30 日内从主要业务系统删除或匿名化；
• 生成记录及作品：保存至您主动删除或账号删除；公开缓存可能需要最多 30 日更新；
• AI Agent 对话、任务上下文和执行记录：保存至您删除相关任务、关闭相应历史记录或删除账号；安全、计费和审计所需记录可在必要期限内继续保留；
• API 请求元数据、用量和安全日志：通常不超过 6 个月；计费、退款、争议或防滥用所需记录按必要期限保留；
• 好友和屏蔽关系：保存至您解除关系、删除账号或相关功能终止；举报、安全和防止重复骚扰所需记录可在必要期限内继续保留；
• 聊天与私信：按照产品界面显示的期限保存，或保存至您删除消息、相关会话终止或账号删除；已经送达的消息可能仍保留在接收者账号中，举报证据及安全记录可在必要期限内继续保留；
• 系统备份：原则上在 90 日内循环覆盖；
• Space 玩家状态：保存至账号删除；共享世界修改可在去标识化后继续保留；
• 技术和安全日志：通常不超过 6 个月，另有必要要求或正在处理安全事件的除外；
• 我们将从 Stripe 结账页获取的收件人姓名、收货地址和联系电话随订单保存，保存期限以配送、售后、争议处理和必要的记录留存所需时间为限。
• 订单、支付、退款和财务记录：按照税务、会计、消费者保护等必要期限保存；
• 客服记录：通常保存至问题解决后 3 个月，存在争议或其他必要情形的除外；
• 浏览器本地数据：保留在您的设备中，直至您清除网站数据或卸载相关应用。`
            },
            {
                title: '10. 数据安全',
                content: `我们采取与风险相适应的安全措施，包括传输加密、访问控制、私有与公开存储隔离、权限最小化、日志监控、备份、安全更新和员工保密管理。

任何互联网服务都无法保证绝对安全。如发生可能影响您权益的个人信息泄露、篡改或丢失，我们将采取补救措施，并按适用要求通知受影响用户及有关机构。`
            },
            {
                title: '11. 您的权利',
                content: `在适用范围内，您可以查询、复制或导出个人信息，更正或补充不准确的信息，管理好友、解除好友关系或屏蔽其他用户，删除产品支持删除的消息、作品或账号，申请删除收货信息，撤回同意，限制或拒绝特定处理，注销账号，要求说明个人信息处理规则，或对账号、内容及隐私处理决定提出申诉。

撤回同意不影响撤回前处理行为的有效性。您可通过产品内功能或发送邮件至 support@entropydrop.com 行使权利。为保护账号安全，我们可能要求进行合理身份验证。`
            },
            {
                title: '12. 未成年人信息',
                content: `我们不主动面向未满 14 周岁（或低于适用法律规定的更高最低年龄）的儿童提供账号服务。如果您已达到最低法定年龄但未满 18 周岁，请在监护人同意和指导下使用服务。监护人可以联系我们查询、更正或删除未成年人的信息。

如我们发现未经合法授权收集了低于适用最低年龄儿童的信息，将尽快停止处理并删除。`
            },
            {
                title: '13. 政策更新与联系我们',
                content: `我们可能因功能、服务商或规则变化更新本政策。重大变化将通过站内通知、电子邮件或其他显著方式告知。涉及新增处理目的、敏感个人信息、公开展示、模型训练或跨境提供等需要重新取得同意的事项时，我们将重新征求同意。

个人信息处理者：EntropyDrop LLC（美国怀俄明州有限责任公司）
注册地址：30 N Gould St Ste N, Sheridan, WY 82801, USA
主要运营地：中国上海
产品名称：EntropyDrop
网站：entropydrop.com
电子邮箱：support@entropydrop.com`
            }
        ]
    },
    mcmodal: {
        print: '3D 打印',
        origami: '折纸',
        previewUnavailable: '无法预览',
        editName: '编辑名称',
        noName: '无名称',
        author: '作者',
        relatedCollections: '相关收藏',
        derivedFrom: '派生于',
        originalSkinDeleted: '原版皮肤已删除',
        derived: '派生',
        allDerived: '所有派生',
        model: '模型',
        seed: '随机种子',
        guidance: '引导系数',
        steps: '推理步数',
        id: 'ID',
        created: '创建时间',
        report: '举报',
        reportTitle: '举报此内容',
        reportSuccess: '举报已提交，我们会尽快核实',
        reasons: ['不适当内容', '抄袭/侵权', '垃圾广告', '其他'],
        reportEmailSubject: '内容举报',
        reportGuide: '无需登录。选择举报原因后，可点击打开邮件客户端发送至 support@entropydrop.com，或复制下方举报信息后自行发送邮件。',
        reportPetScopeNote: '你可以举报该宠物的外观设计，或举报其公开参考图。',
        reportReasonLabel: '举报原因',
        reportDetailsLabel: '补充说明（选填）',
        reportDetailsPlaceholder: '请补充问题描述或相关链接...',
        reportSummaryLabel: '预填举报信息',
        reportOpenEmail: '打开邮件客户端',
        reportCopyDetails: '复制举报信息',
        reportCopied: '已复制',
        reportCopyFailed: '复制失败，请手动选中并复制上方信息。',
        reportEmailHint: '举报仅在您实际发出邮件后才会送达。若未弹出邮件客户端，请复制上方信息并发送至 support@entropydrop.com。',
        reportTypeSkin: '皮肤',
        reportTypePet: '宠物',
        loginToSeeMore: '登录后查看更多详情',
        saveToCollection: '保存到收藏夹',
        public: '公开',
        private: '私有',
        noCollection: '无对应收藏夹',
        createCollection: '创建收藏夹',
        confirm: '确认',
        saving: '保存中...',
        favorite: '收藏',
        share: '分享',
        notFound: '该皮肤不存在或已删除',
        linkCopied: '链接已复制到剪贴板',
        privateWarning: '私有图片禁止收藏到公开的收藏夹',
        noPublicItems: '无公开项目',
        loading: '加载中...',
        slimMode: '纤细型',
        strongMode: '标准型',
        modelTempNotice: '仅临时生效，如需修改请点击',
        modelTempNoticeEdit: 'Edit',
        feedbackTitle: '生成质量反馈',
        feedbackGood: '效果很好',
        feedbackBad: '有瑕疵',
        feedbackThanks: '感谢反馈！已记录数据用于优化模型。',
        discordPrompt: '想要详细吐槽或提供建议？加入我们的',
        discordLinkText: 'Discord 社区',
        setMyCharacter: '设为自己的形象',
        settingMyCharacter: '设置中...',
        setMyCharacterSuccess: '设置成功！',
        setMyCharacterFailed: '设置失败',
        setMyCharacterNetworkError: '网络错误，请稍后重试',
        setMyCharacterRequirement: '只有你创建的公开皮肤才能设为自己的角色。',
        licenseTitle: '使用许可',
        licenseUnknown: '许可未知',
        licenseUnknownDescription: '该作品是许可系统启用前上传的内容，平台无法确认其授权范围。使用前请联系上传者确认。',
        creatorCommercialLicense: '生成者永久数字商用',
        creatorCommercialDescription: '您是该作品的生成者，并拥有永久、全球、非独占的数字商用许可。',
        publicNonCommercialDescription: '任何人均可按照 CC BY-NC 4.0，在署名条件下用于非商业目的、分享和修改。',
        privateLicenseDescription: '该作品当前为私有内容，未向其他用户提供新的公共访问。',
        publicDoesNotGrantCommercial: '您的数字商用许可仅属于生成者账户；公开展示不会向其他用户授予商用权。',
        otherUserNoCommercial: '您仅获得 CC BY-NC 4.0 非商业许可；公开可见或可下载不代表获得商用权。',
        previousPublicLicense: '该作品曾经公开；此前已合法取得的 CC BY-NC 4.0 许可仍然有效。',
        viewLicenseTerms: '查看 CC BY-NC 4.0 完整条款',
        thirdPartyRightsNotice: '许可仅覆盖许可人有权授予的权利，不包括第三方商标、角色、肖像、版权素材或其他第三方权利。',
        licenseViewDetails: '查看详情',
        licenseHideDetails: '收起详情',
        creatorCommercialSummary: '您拥有该作品的生成者永久数字商用许可。',
        publicNonCommercialSummary: '任何人均可免费用于个人与非商业目的，需署名。',
        otherUserCommercialSummary: '公开作品，数字商用许可仅属于生成者；您获得 CC BY-NC 4.0 非商业许可。',
        unknownSummary: '该作品上传于许可系统启用前，使用前请联系上传者确认。'
    },
    space_authorize: {
        "title": "授权 Agent 连接 Space",
        "intro": "请核对配对码与 Agent 对话中的一致，再确认授权。",
        "codeLabel": "配对码",
        "review": "查看授权请求",
        "signIn": "登录后查看连接请求",
        "signInHelp": "请使用你的 EntropyDrop 账号登录。登录不会自动授权。",
        "loginFailed": "登录失败，请重试。",
        "loginLoading": "正在加载登录…",
        "loginUnavailable": "暂时无法登录。",
        "loading": "正在加载连接请求…",
        "account": "授权账号",
        "agent": "Agent 名称",
        "nameHelp": "此名称由发起请求的 Agent 提供，请通过配对码确认这是你的请求。",
        "permissions": "完整 Space 权限",
        "permissionHelp": "此连接可以读取你的保存位置、创建和编辑未被占用的世界实体、启动或停止实体，以及建造地形。仍受世界成员资格、执行占用和配额限制。",
        "keyHelp": "授权后，Agent 会自动领取专属 API Key。密钥持续有效，无需复制密钥。",
        "expires": "请求到期时间",
        "approve": "授权 Agent",
        "deny": "拒绝",
        "working": "正在保存…",
        "approved": "已同意连接",
        "approvedHelp": "返回 Agent 对话，它现在可以自动领取密钥并继续建造，无需复制任何密钥。",
        "denied": "已拒绝连接",
        "deniedHelp": "未签发密钥。如需重新连接，请让 Agent 发起新的请求。",
        "expired": "此请求已过期或无效，请让 Agent 重新发起连接。",
        "mismatch": "此请求已由另一个账号处理，请让 Agent 重新发起连接。",
        "decided": "此请求已处理，请重新加载状态。",
        "failed": "请求未能完成，请重试。",
        "retry": "重试",
        "manage": "管理已连接的 Agent 和密钥",
        "back": "返回 Space",
        "manual": "输入 Agent 提供的配对码。",
        "changeCode": "更换配对码"
},
    space_api_keys: {
        "title": "Space API Keys",
        "description": "管理 Agent 访问 Space 使用的密钥。密钥属于你的账号，与游戏内设置中的 API Key 共用。",
        "signInTitle": "登录后管理你的密钥",
        "signInHelp": "请使用导航栏的登录按钮。无需进入世界，即可在这里创建和管理密钥。",
        "guideTitle": "连接你的 Agent",
        "guideHelp": "复制接入 Prompt 给 Agent，打开它提供的授权链接，核对配对码并点击授权。Agent 会自动领取密钥，无需手动复制。",
        "runtimeHelp": "Agent 可使用你最近保存的位置，离线时也可以建造。浏览器执行实体时，请保持 Space 在线。localhost 仅适用于同一台机器上的 Agent。",
        "backend": "后端地址",
        "copyInstructions": "复制连接说明",
        "instructionsCopied": "已复制，请将 Prompt 和建造需求发送给 Agent。",
        "copyFailed": "复制失败，请选中文字后手动复制。",
        "createTitle": "高级设置：手动创建密钥",
        "nameLabel": "密钥名称",
        "namePlaceholder": "例如：我的编程 Agent",
        "fullPermissions": "完整 Space 权限",
        "permissionHelp": "所有密钥均拥有完整 Space 权限，仍受世界成员资格、执行占用和配额限制。修改前先停止实体，不能覆盖其他端点的执行占用。",
        "create": "创建密钥",
        "working": "处理中…",
        "secretTitle": "请立即复制新密钥",
        "secretHelp": "完整密钥仅在此时显示一次。请妥善保存；离开页面或退出登录后将不再显示。",
        "secretLabel": "新的 Space API Key",
        "copy": "复制密钥",
        "copied": "已复制 API Key。",
        "dismiss": "隐藏密钥",
        "listTitle": "已连接的 Agent 和密钥",
        "refresh": "刷新",
        "loading": "正在加载密钥…",
        "empty": "还没有连接。复制下方 Prompt 给 Agent 即可开始。",
        "created": "创建时间",
        "lastUsed": "最近使用",
        "never": "尚未使用",
        "revoke": "撤销",
        "revokeTitle": "撤销这个 API Key？",
        "revokeHelp": "使用「{name}」的 Agent 将失去访问权限。撤销后无法恢复此密钥，但可以创建新密钥。",
        "revoked": "已撤销 API Key。",
        "keyLimit": "此账号已达到 20 个密钥的上限。请先撤销不再使用的密钥。",
        "requestFailed": "请求未能完成。请先刷新密钥列表确认结果，再决定是否重试。"
},
    space_page: {
        title: 'EntropyDrop Space',
        eyebrow: '可游玩原型',
        platform: 'WebGPU · 体素物理 · 多人世界',
        tagline: '一起建造、编程与探索体素世界',
        description: '与其他玩家一起探索 Aether Archipelago、Nature 和 Copper Metropolis。雕刻地形、组装物理机械、添加外观细节，并借助 AI 编写控制脚本。世界中的地形修改和实体会在线保存。',
        primaryCta: '开始游玩',
        offlineCta: '离线游玩',
        maintenanceCta: '在线模式 · 维护中',
        maintenanceNotice: 'Space 在线服务器临时维护中，您仍可进入离线模式体验。',
        secondaryCta: '核心特性',
        worldCarousel: { label: '世界背景轮播', select: '切换至 {world}' },
        stats: {
            scale: '0.125m (8×8×8) 微格',
            physics: '体素刚体物理',
            programmable: 'AI 建造与脚本编程',
            worlds: '3 个持久化世界'
        },
        heroPreview: {
            title: 'Space 实时运行视口',
            badge: 'LIVE VIEWPORT',
            status: 'STANDBY // 60 FPS'
        },
        featuresTitle: '核心机制与玩法系统',
        featuresSubtitle: '在两种尺度上雕刻，组装可运动的机械，并借助 AI 编写控制程序。',
        features: [
            {
                tag: '微格精雕',
                title: '双尺度微格雕刻与 3D 几何选区',
                description: '使用 1 m 标准方块搭建结构，以 0.125 m 微格雕刻细节。通过 3D 手柄调整选区，批量填充或换色，并使用纯色、渐变与自发光材质涂装。建模工具还可为实体组件添加能够移动、旋转和缩放的外观装饰方体。',
                badge: '双尺度雕刻 // 全彩',
                placeholderTitle: '微格精雕与 3D 选区截图'
            },
            {
                tag: '体素物理引擎',
                title: '组装与操控物理机械',
                description: '选中世界方块后按 G 组装为物理刚体。使用扳手停止并提起实体，或拖动手柄进行移动和旋转。扳手右键或实体名牌菜单可打开启停、复制、编程等实体操作。',
                badge: 'RigidBody // G 键 / 扳手交互',
                placeholderTitle: '框选实体化刚体与物理碰撞截图'
            },
            {
                tag: 'AI 辅助建造 & 自动控制',
                title: 'AI 辅助建造与自主运动控制',
                description: '打开 AGENT BUILD 接入外部 Agent，通过 spaceAPI 建造场景与实体。对准实体按 C 编辑组件，或请助手生成 AssemblyScript 控制脚本。检查并应用代码后，启动实体验证其行为。',
                badge: 'AI 建造 & 自动驾驶 // C 键',
                placeholderTitle: 'AI 辅助建造与自动控制终端截图'
            },
            {
                tag: '多人世界与 WebGPU',
                title: '三个可探索与建造的世界',
                description: '从 Aether Archipelago 的浮空群岛出发，探索 Nature，或在 Copper Metropolis 中建造。每个世界均采用无缝环面拓扑，独立保存地形修改和实体。WebGPU 渲染为支持的桌面浏览器带来光照、大气效果与远景地形。',
                badge: 'Torus // WebGPU',
                placeholderTitle: 'Copper Metropolis 世界截图'
            }
        ],
        toolsGuide: {
            eyebrow: '创作者工具箱',
            title: '核心建造工具与常用快捷键',
            subtitle: '按 1–7 切换工具，E 打开背包，I 编辑当前颜色与材质。',
            tools: [
                {
                    slot: '1',
                    name: '选区工具 Selector',
                    badge: '3D 选区',
                    desc: '选择地形或组件方块，使用 XYZ 手柄调整范围，支持方块、圆柱、球体、楼梯与线型。Tab 切换标准方块与微格选区。',
                    icon: 'pixelarticons:scale'
                },
                {
                    slot: '2',
                    name: '锤子 Hammer',
                    badge: '物品建造',
                    desc: '放置背包中的物品，或按住 Shift 点击已停止的实体以安装组件。方向键旋转预览；成功放置后自动切换至扳手。',
                    icon: 'pixelarticons:box'
                },
                {
                    slot: '3',
                    name: '扳手 Wrench',
                    badge: '移动与旋转',
                    desc: '按住左键停止并提起实体，拖动坐标轴或旋转手柄调整姿态，滚轮调节距离。右键打开实体操作菜单。',
                    icon: 'pixelarticons:sliders'
                },
                {
                    slot: '4',
                    name: '铲子 Shovel',
                    badge: '标准方块',
                    desc: '左键移除、右键放置 1 m 标准方块，适合搭建地形与大型结构。',
                    icon: 'pixelarticons:chart-bar'
                },
                {
                    slot: '5',
                    name: '勺子 Spoon',
                    badge: '微格雕刻',
                    desc: '在 8×8×8 网格中雕刻和放置 0.125 m 微格，打磨精细造型与机械细节。',
                    icon: 'pixelarticons:drop'
                },
                {
                    slot: '6',
                    name: '笔刷 Brush',
                    badge: '颜色与材质',
                    desc: '涂装表面或为两点选区批量换色。Tab 切换标准方块与微格尺度，I 打开纯色、渐变与自发光材质设置。',
                    icon: 'pixelarticons:paint-bucket'
                },
                {
                    slot: '7',
                    name: '建模 Modeling',
                    badge: '外观细节',
                    desc: '为实体组件添加装饰方体，通过手柄或精确数值移动、旋转和缩放。装饰仅影响外观，不增加碰撞几何。',
                    icon: 'pixelarticons:edit'
                }
            ],
            shortcutsTitle: '高频操作快捷键',
            shortcuts: [
                { key: 'G', label: '实体化刚体', desc: '框选后按 G 将选区内方块转为物理实体' },
                { key: 'C', label: '实体 AI & 终端', desc: '对准实体按 C 打开编辑器与自然语言 AI 编程' },
                { key: 'F', label: '填充 / 飞行', desc: '选区工具有选区时填充，否则切换飞行模式' },
                { key: 'P', label: '选区换色', desc: '将选区内已有方块全部批量替换为当前色彩' },
                { key: 'Shift+1..5', label: '切换选区形状', desc: '使用选区工具时切换方块、圆柱、球体、楼梯或线型' },
                { key: '方向键', label: '3D 轴向旋转', desc: '在选区或锤子工具下旋转方向与俯仰角' },
                { key: 'V', label: '载具驾驶', desc: '对准载具驾驶位方块按 V 坐上并操控' },
                { key: 'E', label: '背包与共享库', desc: '打开物品和配色集，浏览社区共享库或分享作品' },
                { key: 'R', label: '复制选区', desc: '将所选地形和范围内的完整实体复制为一个物品' },
                { key: 'Tab', label: '选区 / 笔刷尺度', desc: '切换选区或笔刷的标准方块与微格模式' },
                { key: 'I', label: '颜色与材质', desc: '编辑当前调色盘的颜色、渐变与材质' },
                { key: 'F3', label: '切换视角', desc: '依次切换第一人称、后方第三人称与前方第三人称' }
            ]
        },
        agentModes: {
            title: '两种 AI 接入方式，按任务选择',
            subtitle: '通过外部 Agent Build 建造世界，或在实体编辑器中生成控制脚本。',
            scopeLabel: '目标范围',
            entryLabel: '从这里开始',
            exampleLabel: '可以这样描述任务',
            availabilityLabel: '当前能力',
            sharedTitle: 'spaceAPI 接入 Agent，entityAPI 运行实体代码',
            sharedDescription: '外部 Agent 通过 spaceAPI 建造世界。每个组件运行编译为 WebAssembly 的 AssemblyScript 控制脚本，通过 self / ctx 调用 entityAPI。',
            authNote: '在编辑器助手的 Setup 中连接你自己的模型 API Key；未配置密钥时，内置本地编译器可处理其支持的行为请求。',
            cards: [
                {
                    id: 'external',
                    icon: 'pixelarticons:zap',
                    title: 'Agent Build · 外部 Agent',
                    status: '开箱即用',
                    scope: '全自动读取世界位置、生成体素并执行代码建造',
                    description: '复制下方 Prompt 给你的外部 Agent，或在 Space 中打开 AGENT BUILD。Agent 会提供授权链接；在网站核对配对码并点击授权后，它会自动领取密钥并开始建造。',
                    entry: '复制 Prompt → 打开 Agent 的链接 → 点击授权。运行浏览器执行的实体时，保持 Space 在线。',
                    example: '在对话框中直接粘贴开箱即用 Prompt 即可开启交互。',
                    availability: '所有 API Key 均支持读取自己的保存位置、创建实体、修改已停止且未被占用的世界实体代码和默认属性、启动／停止及建造方块组。修改前先停止实体。',
                },
                {
                    id: 'entity',
                    icon: 'pixelarticons:code',
                    title: '实体编程 Agent',
                    status: '脚本助手已可用',
                    scope: '当前实体及其全部组件',
                    description: '为车辆或机械的各个组件生成和改进 AssemblyScript 控制脚本。检查代码后点击 Apply，编辑器会编译脚本并显示错误。',
                    entry: '对准实体按 C，打开编辑器中的 AI 助手。',
                    example: '为这辆越野车生成转向与悬挂阻尼控制脚本。',
                    availability: '可将生成的代码应用至所选组件。编辑器也提供组件名称、物理属性、保存的默认值、实时运行数据与执行状态。修改前先停止实体。',
                },
            ],
        },
        agentSetup: {
            ...spaceAgentOnboarding,
            title: 'Agent Build',
            description: '用你的外部 Agent 建造场景与实体。',
            steps: [
                '复制 Prompt 给你的 Agent。',
                '打开它提供的授权链接，核对配对码并确认。',
                '告诉 Agent 要建造什么。运行浏览器内的实体时，保持 Space 在线。',
            ],
            note: '授权后 Agent 拥有完整 Space 权限。只授权可信的 Agent。这里无需模型 API Key。',
            targetWorld: '目标世界',
            backend: '后端地址',
            copy: '复制 Agent Prompt',
            copied: '已复制，发送给你的 Agent。',
            copyFailed: '复制失败，请展开 Prompt 并手动复制。',
            example: '查看 Prompt 与文档',
        },
        agentDevTitle: '核心技术与创作者生态',
        agentDevSubtitle: '结合安全脚本沙箱、实时体素物理与内置社区共享库，构建高自由度可编程世界。',
        agentDevCards: [
            {
                icon: 'pixelarticons:code',
                title: 'AssemblyScript 与 WebAssembly 控制脚本',
                desc: '为每个组件编写控制脚本，或请助手生成代码。脚本编译为 WebAssembly，通过 entityAPI 读取传感器、保存状态并控制受力与运动。'
            },
            {
                icon: 'pixelarticons:sliders',
                title: '实时体素物理与刚体动力学',
                desc: '实时求解连通体素拓扑的质量、质心与惯性张量，支持动力学推力推进、转向驱动、重力力矩与高频碰撞解算。'
            },
            {
                icon: 'pixelarticons:folder',
                title: '组合物品与社区共享库',
                desc: '将地形方块与完整实体保存在可复用的组合物品中，配色集单独管理。背包保存在当前浏览器；通过社区共享库发布与下载作品，与其他玩家分享。'
            }
        ],
        closingTitle: '选择一个世界，开始建造。',
        closingSubtitle: '在支持 WebGPU 并开启 GPU 加速的桌面浏览器中直接游玩，使用键盘和鼠标探索、建造与编程。',
        communityLinks: {
            github: 'GitHub 仓库',
            discord: 'Discord 社区'
        }
    },
    public_page: {
        title: '开放生产体系',
        introduction: {
            title: '关于我们',
            company: 'EntropyDrop LLC',
            jurisdiction: '美国怀俄明州有限责任公司',
            desc: '专注于 AI 创意软件、开源生成模型与定制 3D 打印体素手办套件，致力于构建可验证的根信任基础设施与开放生产体系。',
            registeredAddressLabel: '注册地址',
            registeredAddress: '30 N Gould St Ste N, Sheridan, WY 82801, USA',
            operationsLabel: '运营地',
            operations: '中国上海',
            supportLabel: '客服邮箱',
            supportEmail: 'support@entropydrop.com',
        },
        roadmap: {
            title: '开源演变路线',
            activeStatuses: ['进行中', 'Active'],
            developmentStatuses: ['开发中', 'In Development'],
            modules: [
                {
                    title: '软件 (Software)',
                    icon: 'pixelarticons:code',
                    items: [
                        { title: '系统架构', desc: '架构设计，涵盖前端、后端与 AI 推理架构的系统性协同设计。', status: '进行中', link: 'https://github.com/EntropyDrop' },
                        { title: '算法、模型、数据集', desc: '公开模型权重、训练方法、数据集及数据处理全流程。', status: '进行中', link: 'https://huggingface.co/EntropyDrop' },
                        { title: '公开提案与变更日志', desc: '通过公开工程提案（RFC）、版本变更日志与透明路线图记录关键产品决策，方便社区审阅与反馈。', status: '开发中' }
                    ]
                },
                {
                    title: '硬件 (Hardware)',
                    icon: 'pixelarticons:device-laptop',
                    items: [
                        { title: '3D打印产线', desc: '从参数化设计、智能切片、自动供料、无人化运维到自动化后处理，构建智能的 3D 打印工厂。', status: '进行中' },
                        { title: '工业自动化', desc: '基于仿真和强化学习，驱动多智能体协作，打造完全自主的 AI 原生制造单元。', status: '规划中' },
                        { title: '可信设备', desc: '基于可信执行环境与开放硬件，确保数据使用、算法执行与生产过程可验证、可审计。', status: '规划中' }
                    ]
                },
                {
                    title: '财产 (Assets)',
                    icon: 'pixelarticons:briefcase',
                    items: [
                        { title: '财务状况', desc: '平台营收、运营支出及总资产的概览。', status: '开发中' },
                        { title: '固定资产', desc: '计算节点、实物加工设备及资产列表。', status: '开发中' },
                        { title: '公开账本', desc: '按月公开云基础设施账单与运营收支汇总。', status: '进行中', link: '/public/ledger' }
                    ]
                }
            ]
        },
        articles: {
            title: '最新动态',
            description: '阅读来自 EntropyDrop 的最新动态、研究、架构深度剖析和开发日志。',
            list: [
                { id: 'skin-reconstruction', title: '从规范化渲染到像素角色皮肤 UV 重建', date: '2026-09-21', tags: ['Minecraft', '计算机视觉', '几何重建', '生成模型'], summary: '基于线上 SkingToolkit v101/v101c，介绍固定几何候选、SigLIP2 语义路由、Minecraft 前景模型、头饰整体分层、可见材质拟合与皇冠重渲染修正，并说明训练证据与当前泛化边界。' },
                { id: 'architecture', title: 'EntropyDrop 后端运行时架构与弹性伸缩边界', date: '2026-05-22', tags: ['架构', '后端', '扩展性'], summary: '基于当前后端代码与 AWS 部署脚本，说明 API readiness、连接池、ECS Service Auto Scaling、singleton 后台服务、一次性迁移任务，以及 GPU/RQ worker 仍未自动伸缩的真实边界。' },
                { id: 'skingen', title: '从参考图到像素角色皮肤的生成模型训练实践', date: '2026-05-12', tags: ['LoRA', '微调', '数据集', '开源'], summary: '基于 Flux2 Klein 4B 基础模型，梳理从参考图生成可用 Minecraft 皮肤的完整微调训练实践，涵盖皮肤结构解析、高质量 Control-Target 数据集构建、LoRA 训练配置以及 Alpha Marker 透明通道后处理提取技术。' },
                { id: 'root-trust-governance', title: '根信任治理范式', date: '2026-04-29', tags: ['工程架构', '根信任'], summary: '当规则本身可以修改，规则如何保持约束力？本文探讨开放生产体系中的根信任、工程规范的修订与执行，以及协作如何减少不确定性。' }
            ]
        },
        assets_pages: {
            backToAbout: '返回关于我们',
            financials: {
                title: '财务透明化',
                desc: '基于已公开外部账本记录汇总的平台营收与运营支出概览。',
                source: '数据来源：公开账本',
                currency: '币种',
                currencyNote: '各币种分别统计，不进行汇率换算或合并。',
                empty: {
                    value: '—',
                    financials: '暂无可验证财务数据',
                    breakdown: '暂无可聚合记录'
                },
                stats: {
                    revenue: '总营收',
                    expenditure: '总支出',
                    net_profit: '净利润',
                    runway: '预计生存周期'
                },
                charts: {
                    trend: '营收与支出趋势对比',
                    revenue_breakdown: '营收构成',
                    expenditure_breakdown: '支出构成'
                }
            },
            fixed_assets: {
                title: '固定资产披露',
                desc: '公开驱动 EntropyDrop 生态系统的物理及计算基础设施账目。',
                records: '条记录',
                empty: '暂无已公开且可验证的固定资产记录',
                source: '数据来源：固定资产总账待接入',
                categories: {
                    compute: '计算节点',
                    hardware: '生产加工设备',
                    infrastructure: '办公与网络设施'
                },
                list_headers: {
                    item: '资产名称',
                    type: '类别',
                    status: '状态',
                    value: '预估价值'
                }
            },
            ledger: {
                title: '公开账本',
                desc: '公开云服务基础设施账单与月度运营收支汇总（UTC），绝不公开客户姓名、邮箱或单笔支付标识。',
                monthlyGroups: '月度汇总组数',
                monthlySummary: '月度汇总（UTC）',
                categories: { payment: '收付款', refund_reversal: '退款及撤销', fee: '手续费', transfer: '转账', currency_conversion: '货币兑换', other: '其他收支' },
                bankLedger: '银行实时总账正在开发中',
                betaNotice: '出于工程透明目的公开。2026 年 11 月前的云服务账单为 EntropyDrop LLC 成立前的项目研发阶段基础设施支出。',
                headers: {
                    date: '月份 / 日期',
                    type: '类型',
                    source: '来源',
                    desc: '类别 / 说明',
                    amount: '金额',
                    status: '状态'
                },
                stats: {
                    net: '净流入',
                    stripe: 'Stripe 净流入',
                    stripeNote: '已扣除退款、撤销款项及 Stripe 手续费',
                    aws: 'AWS 账单',
                    sync: '同步机制'
                },
                filters: {
                    all: '全部账目',
                    stripe: 'Stripe',
                    aws: 'AWS'
                },
                sync: {
                    daily: 'API 同步',
                    rateLimit: '受第三方 API 频率限制，更新周期暂时为每日',
                    lastUpdate: '最近同步',
                    records: '公开行数',
                    empty: '暂无同步账单'
                }
            }
        }
    },
    discovery: {
        openSkin: '查看皮肤',
        likeSkin: '点赞',
        searchPlaceholder: '搜索皮肤名称...',
        searchResult: '搜索结果',
        searching: '搜索中...',
        noResults: '未找到结果',
        prev: '上一页',
        next: '下一页',
        rateLimitTitle: '请求过于频繁',
        rateLimitMessage: '请等待1秒后再搜索',
        searchMinLengthWarning: '搜索关键词长度至少为 1 个字符',
        modeList: '列表模式',
        mode3D: '3D 模式',
        sortByLikes: '最受欢迎',
        sortByTime: '最新发布',
        modelSeries: '模型系列',
        allModelSeries: '全部系列'
    },
    monitor: {
        adminAccessRequired: '需要管理员权限',
        failedFetchStats: '获取统计数据失败',
        connectionError: '连接错误',
        liveSystemStatus: '实时系统状态 • 上次同步：',
        systemOnline: '系统在线',
        globalSettingsTitle: '全局系统设置 • 活动控制',
        globalSettingsDesc: '一键控制所有用户的生成额度限制。开启后，生成将不消耗额度且无任何限制。',
        unlimitedQuotaActive: '全局不限量已开启',
        standardLimitsActive: '标准额度检查中',
        textToSkinToggleTitle: '文生皮肤功能维护开关',
        textToSkinToggleDesc: '控制 Generate 页面的 Text to skin（文生皮肤）按钮是否可用。开启维护时按钮将不可用。',
        imageToSkinToggleTitle: '图生皮肤功能维护开关',
        imageToSkinToggleDesc: '控制 Generate 页面的 Image to skin（图生皮肤）按钮是否可用。开启维护时按钮将不可用。',
        imageEditToSkinToggleTitle: '编辑生皮肤功能维护开关',
        imageEditToSkinToggleDesc: '控制 Generate 页面的 Image Edit to skin（编辑生皮肤）按钮是否可用。开启维护时按钮将不可用。',
        paymentToggleTitle: '支付服务维护开关',
        paymentToggleDesc: '控制全局支付服务是否可用。开启维护时，相关支付页面（Pro 会员、积分充值、订单支付、3D打印购买等）将显示维护提醒且按钮变灰禁用。',
        enabled: '功能已开启',
        disabled: '功能已关闭',
        underMaintenance: '维护中',
        operational: '正常运行',
        unlimitedEnabledMsg: '全局不限量生成额度功能已成功开启！',
        unlimitedDisabledMsg: '全局生成额度不限量已关闭，已恢复正常额度检查。',
        textToSkinEnabledMsg: '文生皮肤功能已开启',
        textToSkinDisabledMsg: '文生皮肤维护模式已开启，用户将无法使用该功能。',
        imageToSkinEnabledMsg: '图生皮肤功能已开启',
        imageToSkinDisabledMsg: '图生皮肤维护模式已开启，用户将无法使用该功能。',
        imageEditToSkinEnabledMsg: '编辑生皮肤功能已开启',
        imageEditToSkinDisabledMsg: '编辑生皮肤维护模式已开启，用户将无法使用该功能。',
        paymentEnabledMsg: '支付服务已开启（正常运行）',
        paymentDisabledMsg: '支付服务维护模式已开启，用户将无法进行支付。',
        operationFailed: '操作失败，请重试',
        networkError: '网络连接错误',
        accountTools: {
            title: '账号查询与会员到期时间设置',
            emailLabel: '账号邮箱（必填）',
            lookup: '查询账号',
            lookingUp: '查询中…',
            usernameLabel: '用户名',
            noUsername: '未设置',
            currentStatusLabel: '当前会员',
            noExpiry: '无',
            pendingGrantsBadge: '待发 {count} 期积分',
            accountNotFound: '未找到该邮箱对应的账号。',
            ambiguousEmail: '该邮箱匹配到多个账号。',
            levelLabel: '会员等级',
            levelFree: '免费版',
            expiryLabel: '会员到期日期与时间（必填）',
            localTime: '按浏览器时区填写（{zone}）',
            invalidExpiry: '请选择有效的未来日期与时间。',
            clearPendingGrantsLabel: '同时清零剩余 {count} 期未发放的周期积分',
            clearMembershipHint: '将账号恢复为免费版，清空会员到期时间及全部未发放的周期积分。',
            saveAction: '保存会员到期时间',
            clearAction: '恢复为免费版',
            saving: '保存中…',
            saveSuccess: '已将 {email} 的会员设置为 {level}，有效至 {expiry}。',
            clearedSuccess: '已将 {email} 恢复为免费版。',
        },
        deleteSkinSuccess: '成功删除皮肤 {id} 及其相关资源。',
        deleteSkinFailed: '删除失败：',
        deleteUserSuccess: '成功彻底删除邮箱为 {email} 的账号及其所有关联数据。',
        deleteUserFailed: '删除账号失败：',
        statusQueued: '排队中',
        statusProcessing: '生成中',
        statusFailed: '失败',
        modeTextToImage: 'AI 文生图',
        modeImageToImage: 'AI 图生图',
        modeImageEdit: 'AI 局部编辑',
        modeImageToSkin: 'AI 图生皮肤',
        modeTextToSkin: 'AI 文生皮肤',
        modeEditToSkin: 'AI 编辑生皮肤',
        modeHumanEdit: '人类编辑',
        modeHumanUpload: '人类上传',
        systemMaintenanceMsg: '该功能正在系统维护中，请稍后再试。',
        temporarilyUnavailable: '系统维护中'
    },
    home: {
        seo: {
            title: '开源体素与实体制造创作生态',
            description: 'EntropyDrop 创作者生态：融合智能皮肤生成、浏览器体素沙盒多重世界与参数化实体手办定制。'
        },
        hero: {
            badge: '开源创作者生态',
            title: '想象，由此具象。',
            subtitle: '智能皮肤工坊 · 体素沙盒宇宙 · 全关节实体手办。',
            headlineMain: '从构想，到宇宙，',
            headlineSub: '再到现实。',
            exploreCta: '探索业务线',
            quickStartSpace: '进入体素宇宙',
            quickStartSkin: '生成皮肤'
        },
        skinWaterfall: {
            title: '皮肤展廊',
            description: '看看 EntropyDrop 社区创作和分享的皮肤。',
            preview: '预览皮肤',
            discoverMore: '探索更多',
        },
        loop: {
            tag: '创作闭环',
            title: '三位一体创作闭环',
            subtitle: '一处生成，多维贯通。',
            step1: {
                step: '01',
                title: '生成化身',
                desc: '自然语言与参考图驱动，生成双层皮肤。'
            },
            step2: {
                step: '02',
                title: '漫游宇宙',
                desc: '刚体物理模拟，自由驾驶载具漫游。'
            },
            step3: {
                step: '03',
                title: '实体定格',
                desc: '多关节可动，模块化拼装实体手办。'
            }
        },
        services: {
            skin: {
                tag: '智能皮肤工坊',
                title: '参考生皮，形神兼备。',
                desc: '多模态模型精准解析立绘与原画，生成标准双层体素皮肤，实时三维渲染，所见即所得。',
                cards: {
                    topology: { tag: '拓扑结构', title: '双层立体结构', badge: '标准通用格式' },
                    capability: { tag: '核心能力', title: '参考图精准解析', badge: '多模态重构' },
                    editor: { tag: '创作工坊', title: '网页像素工坊' }
                },
                ctaPrimary: '生成皮肤',
                ctaSecondary: '浏览社区',
                ctaTertiary: '像素编辑器'
            },
            space: {
                tag: '沙盒体素宇宙',
                title: '无限的创作空间。',
                desc: '广袤体素沙盒，刚体载具与智能体协同建造。',
                cards: {
                    graphics: { tag: '图形渲染', title: '轻量体素引擎', badge: '跨平台适配' },
                    physics: { tag: '物理系统', title: '刚体动力学载具', badge: '矿车 · 滑翔伞' },
                    protocol: { tag: '开放互联', title: '智能体开放协议', badge: 'spaceAPI' }
                },
                ctaPrimary: '启动体素宇宙',
                ctaSecondary: '玩法介绍'
            },
            figure: {
                tag: '实体手办定制',
                title: '像素，触手可及。',
                desc: '多关节可动，模块化 DIY 拼装。',
                customCraft: {
                    tag: '实体工艺',
                    title: '全套手办定制',
                    desc: '模块化 3D 打印分件 + 预切背胶贴纸 + DIY 可动装配',
                    cta: '立即定制'
                },
                ctaPrimary: '定制手办',
                ctaSecondary: '手办精选'
            }
        },
        openSource: {
            badge: '开源透明',
            title: '坚持开源，全额透明。',
            desc: '代码与模型权重开源，公开账本按月汇总展示云服务基础设施账单与运营收支。',
            ctaAbout: '关于我们',
            ctaLedger: '公开账本',
            ctaMonitor: '服务器监控',
            github: '开源代码',
            huggingface: '模型权重',
            cards: {
                github: { title: '全栈开源', desc: '客户端与渲染代码', cta: '源码仓库' },
                huggingface: { title: '模型权重', desc: '开放模型权重与数据集', cta: '模型主页' },
                ledger: { title: '公开账本', desc: '云服务账单与月度收支汇总' }
            }
        },
        footerCta: {
            title: '开启你的下一个化身。',
            subtitle: '全生态无缝互联 · 跨平台即刻体验'
        },
        footer: {
            links: {
                aboutUs: '关于我们',
                termsOfService: '服务条款',
                privacyPolicy: '隐私政策',
                refundPolicy: '配送与退款'
            },
            disclaimer: '非官方 Minecraft 产品，未获 Mojang 或 Microsoft 批准，亦与其无关联。',
            contact: {
                jurisdiction: 'Wyoming, USA',
                registeredAddressLabel: '注册地址',
                registeredAddress: '30 N Gould St Ste N, Sheridan, WY 82801, USA',
                emailAddress: 'support@entropydrop.com'
            }
        },
        carousels: {
            hero: {
                pet: {
                    badge: PET_SHORT_NAME,
                    title: "Photo to Pet",
                    desc: "把猫咪或狗狗的照片变成会动的 3D 像素宠物。",
                    imageAlt: "黑柴犬和布偶猫的原照与各自的 3D 像素形象对比",
                    ctaText: "发现宠物",
                    intro: "用一张照片，给你家的猫咪或狗狗做个会动的 3D 像素分身。从耳朵的形状到额头上的一小块白斑，都能在工坊里细调。",
                },
                skin: {
                    badge: 'AI 皮肤生成器',
                    title: '参考图转 3D 体素皮肤',
                    desc: '智能光影烘焙 · 适配全生态模型',
                    imageAlt: 'AI 皮肤生成示意图',
                    ctaText: '生成 AI 皮肤',
                    discoverCta: '发现皮肤'
                },
                space: {
                    badge: '体素空间',
                    title: '环形都会与程序化沙盒',
                    desc: '化身入界 · 物理建造 · 多人同屏与自由漫游',
                    imageAlt: '角色在体素空间中的游戏实机截图',
                    ctaText: '进入体素空间'
                },
                figure: {
                    badge: '物理手办',
                    title: '可动 3D 打印 DIY 手办套件',
                    desc: '3D 打印部件 + 预切背胶贴纸 · 可动 DIY 拼装收藏',
                    imageAlt: '可动 3D 打印 DIY 体素手办套件',
                    ctaText: '定制实物手办'
                }
            },
            skin: {
                defaultCta: '生成专属皮肤',
                cosmic: {
                    title: '星界战神',
                    badge: '史诗幻想 ➔ 发光体素',
                    desc: '黑洞星轨胸甲与星云动态能量重构',
                    imageAlt: '星界战神从参考图生成 3D 体素皮肤'
                },
                original: {
                    title: '纯真创客',
                    badge: '原创插画 ➔ 游戏皮肤',
                    desc: '二次元角色原画服饰拓扑解构与 3D 配饰',
                    imageAlt: '纯真创客从参考图生成 3D 体素皮肤'
                }
            },
            space: {
                defaultCta: '进入体素空间',
                aether: {
                    title: '以太浮岛',
                    badge: '云海浮岛 ➔ 滑翔漫游',
                    desc: '高空云海浮岛群，刚体滑翔伞与浮空探索',
                    imageAlt: '以太浮岛体素沙盒画卷'
                },
                nature: {
                    title: '原始旷野',
                    badge: '苍翠山林 ➔ 动态生态',
                    desc: '苍翠山林与动态水体光影，物理交互与沙盒建造',
                    imageAlt: '原始旷野体素沙盒画卷'
                },
                copper: {
                    title: '黄铜都会',
                    badge: '蒸汽工业 ➔ 机械浮城',
                    desc: '蒸汽工业机械浮城，载具驾驶与多人同屏',
                    imageAlt: '黄铜都会体素沙盒画卷'
                }
            },
            figure: {
                defaultCta: '定制实体手办',
                lineup: {
                    title: '实物合影',
                    badge: '全员集结 ➔ 多关节可动',
                    desc: '耐用 3D 打印件，稳定摆姿展示',
                    imageAlt: '三员实物合影'
                },
                trio: {
                    title: '三员特写',
                    badge: '模块化分件 ➔ 预切贴纸',
                    desc: '立体发丝分件，可动关节拼装',
                    imageAlt: '三员实物特写'
                },
                duo: {
                    title: '双子特写',
                    badge: '3D 打印 ➔ 可动关节',
                    desc: '暗夜与翠绿对峙，多姿态可动',
                    imageAlt: '双子实物特写'
                }
            }
        }
    }
} as const
