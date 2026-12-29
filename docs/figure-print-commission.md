# CUTE-10cm 委托制作

3D Printing 页面载入皮肤后可选择 CUTE-10cm（默认）、STD-10cm 或 STD-13cm。两个 STD 型号支持预览和按权限下载 STL、A4 贴纸 PNG 与切割 SVG。直接导入的本地 PNG 仅供预览。分享链接可用 `/figure/3dprint?id=<作品编号>&model=std13cm` 打开 13 cm 款，也兼容 `model=std-13cm`。

仅 CUTE-10cm 对应实物委托套件。有皮肤时，右上角展示「委托制作 / Order a Figure Kit」。未选择皮肤时展示手办样图、14+ 收藏摆件说明与皮肤选择入口。下单抽屉显示上海发货及 DDP 包税说明。MCModal 传入作品编号、名称、发布者和公共许可等来源信息；来源链接使用站内作品页，贴纸使用正式域名，不输出 CDN 签名地址。

当前套餐：3D 打印白模部件＋已切割好的半透明防轻微泼溅贴纸及贴纸安装辅助工具，不含组装与代贴服务，用户自行组装粘贴。单价与整单运费（美元 USD）以服务端配置为准（可在手办管理中配置，整单运费无论购买多少套仅收取一次）；从中国上海发货。所有支持的目的地均采用 DDP（Delivered Duty Paid，含进口关税与清关费）。预计制作 2 天，运输时长因目的地而异。预览中移动部件不会影响订单。下单抽屉列明产品名称、定制皮肤 ID、约 10 × 6.7 × 4.1 cm 的成品尺寸及物料：已切割好的半透明防轻微泼溅贴纸 2 份（无需自行裁剪，含 1 份备用）；头部、躯干、左右手臂、左右腿各 1 件；长关节 1 个、短关节 4 个（双肩和双腿各 2 个）；镊子和一字螺丝刀各 1 件，用于辅助贴纸安装，无需 PTFE 管。

旧版 `PrintPage` 已删除，`/skin/print` 仅作为旧链接重定向到 `/figure/3dprint`。订单中的添加按钮直接进入新页面。

## 开放下单与配送范围

复用 `GET /api/orders/model-stock?order_type=print`、`POST /api/orders` 和订单页付款。服务端 `model_sales_limits` 配置 `model_type = "Cute DIY Kit"`（`order_type = "print"`）。移除地址簿时先备份数据库，更新后台与 API，待旧实例全部退出再执行 `alembic upgrade c6f30da84279`，最后发布前端。库存接口返回实时 `stock`，页面展示后端价格（显式标注 `USD`），不展示库存数量；未配置、价格无效或库存不足时不允许下单。型号与订单 SKU 的对应关系维护在 `figureModels.ts`。

下单时可选择数量，默认 1 套，最多 10 套，并受实时可用库存限制。`POST /api/orders` 通过 `quantity` 一次提交，服务端按每套价格与当前全局手办优惠计算总额；仍为每套保存独立的订单明细和皮肤快照，不使用独立数量列。服务端可合并同一用户、支付方式、优惠版本与费率、整单运费一致且尚未确认付款的购物车，合并后也不得超过 10 套或该型号可用库存。「立即购买」单独建单。每笔订单寄往一个地址。

默认配送范围为 Stripe Checkout 支持且本站可校验的国家和地区。后端可通过 `SUPPORTED_SHIPPING_COUNTRIES` 缩小范围。下单抽屉和待付款订单页提示用户在 Stripe Checkout 选择可配送的目的地，填写收件人、地址和联系电话。各地省州、城市和邮编要求可能不同，订单详情和管理后台仅展示实际提供的字段。本站不提供个人地址簿。创建或合并购物车不要求地址，重新付款时也无需在本站选择地址。

## 运费与全局优惠设置

管理员在「手办管理 → 运费设置」配置每笔 CUTE 套件订单的统一美元运费，所有支持地区按相同标准每单收取一次，允许设为 0（免运费），最多两位小数。`GET/PATCH /api/figure/models/shipping` 要求管理员权限；保存时带 `expected_version`，冲突后刷新设置。运费不参与全局手办优惠。

公开型号列表和创建订单读取同一配置；下单提交 `expected_shipping_fee` 与 `global_discount_version`，若已变化则返回 `figure_shipping_changed` 或 `figure_discount_changed`，页面自动刷新最新价格和运费，用户确认后再次下单。已有订单继续使用保存的运费与折扣率。

## Stripe 结账、Webhook 与人工审核

订单页「立即支付」与下单抽屉「购买」均通过 Stripe Checkout 完成支付。前端请求 `POST /api/orders/{id}/create-checkout-session`，服务端校验库存预留和金额，创建托管的 Stripe Checkout Session。实物订单启用 `shipping_address_collection`（由后端传入当前允许的目的地列表）与 `phone_number_collection`，积分包和 Pro 无需收货地址。前端校验返回的 `https://checkout.stripe.com/...` 后，在当前标签页跳转。

支付完成后，服务端通过 `POST /api/orders/{id}/pay` 主动核验或 `POST /api/webhooks/stripe` 签名事件确认付款，幂等更新订单状态和 Stripe 交易标识。服务端校验该次 Checkout 收件信息和联系电话，并将其保存为本单的 `address_snapshot`。订单页和后台从订单快照读取收货信息，地址第二行也会保留。若支付成功但收货信息缺失或不合规，订单保持已付款并标记 `awaiting_address`。用户可联系支持团队确认，管理员无法通过审核或启动生产，可拒绝订单并退款，再由用户重新下单填写正确地址。

用户可在订单页下载已付款订单的 PDF 收据。收据列明 `EntropyDrop LLC`、怀俄明州注册地址和 Stripe 交易编号，实物订单另列上海发货与 DDP 包税说明。

付款和收货信息校验通过、库存充足时，新打印订单进入 `awaiting_review`。管理员在 `/figure/manage` 勾选核查确认后通过审核，按「待生产 → 生产中 → 已发货 → 已完成」流转；发货时根据该笔订单填写实际承运商（`shipping_carrier`）与物流单号（`tracking_number`），服务端发送站内信并将承运商与单号同步至对应的 Stripe PaymentIntent。若审核拒绝，必须填写用户可见原因，服务端通过 Stripe Refunds API 发起整单原路全额退款并恢复库存，后台对账任务定期同步待确认退款状态。
