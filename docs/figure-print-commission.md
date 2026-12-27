# CUTE-10cm 委托制作

3D Printing 页面载入皮肤后可选择 CUTE-10cm（默认）、STD-10cm 或 STD-13cm。两个 STD 型号支持预览和按权限下载 STL、A4 贴纸 PNG 与切割 SVG。直接导入的本地 PNG 仅供预览。分享链接可用 `/figure/3dprint?id=<作品编号>&model=std13cm` 打开 13 cm 款，也兼容 `model=std-13cm`。

仅 CUTE-10cm 对应实物委托套件。有皮肤时，右上角展示「委托制作 / Order a Figure Kit」。未选择皮肤时展示 CUTE-10cm 套件定价规格概览、中国上海发货 · 美国 DDP 包税直邮标识、14+ 收藏摆件说明，以及收藏夹与发现入口。MCModal 传入作品编号、名称、发布者和公共许可等来源信息；来源链接使用站内作品页，贴纸使用正式域名，不输出 CDN 签名地址。

当前套餐：3D 打印白模部件＋已切割好的半透明防轻微泼溅贴纸及贴纸安装辅助工具，不含组装与代贴服务，用户自行组装粘贴。单价与整单运费（美元 USD）以服务端配置为准（可在手办管理中配置，整单运费无论购买多少套仅收取一次）；中国上海发货，仅支持寄往美国（US），采用 DDP（Delivered Duty Paid，包税完税交付，含美国进口关税与清关费）；预计制作 2 天，运输约 10 个工作日。预览中移动部件不会影响订单。下单抽屉列明产品名称、定制皮肤 ID、约 10 × 6.7 × 4.1 cm 的成品尺寸及物料：已切割好的半透明防轻微泼溅贴纸 2 份（无需自行裁剪，含 1 份备用）；头部、躯干、左右手臂、左右腿各 1 件；长关节 1 个、短关节 4 个（双肩和双腿各 2 个）；镊子和一字螺丝刀各 1 件，用于辅助贴纸安装，无需 PTFE 管。

旧版 `PrintPage` 已删除，`/skin/print` 仅作为旧链接重定向到 `/figure/3dprint`。订单中的添加按钮直接进入新页面。库存、地址和下单 API 为新流程共用接口，继续保留。

## 开放下单与美国 DDP 地址规则

复用 `GET /api/orders/model-stock?order_type=print`、地址管理、`POST /api/orders` 和订单页付款。服务端 `model_sales_limits` 配置 `model_type = "Cute DIY Kit"`（`order_type = "print"`）。部署时先运行 `alembic upgrade head`，再同步更新前后端。库存接口返回实时 `stock`，页面展示后端价格（显式标注 `USD`），不展示库存数量；未配置、价格无效或库存不足时不允许下单。型号与订单 SKU 的对应关系维护在 `figureModels.ts`。

下单时可选择数量，默认 1 套，最多 10 套，并受实时可用库存限制。`POST /api/orders` 通过 `quantity` 一次提交，服务端按每套价格与当前全局手办优惠计算总额；仍为每套保存独立的订单明细和皮肤快照，不使用独立数量列。只有地址 ID 相同且收件人、国家或地区、省州、城市、邮编、详细地址、电话与原订单快照一致时，才合并待付款订单；合并后也不得超过 10 套或该型号可用库存。

收货地址按「收件人姓名 → 国家或地区 → 省/州/地区、城市 → 详细地址 → 邮编 → 联系电话」填写。定制实物手办目前仅开放寄往美国（`US`），前后端地址规则均校验 `country == "US"`（非美国目的地返回 `country_unsupported`），收件人姓名、州缩写（2 位美国邮政州码）、城市、详细地址、ZIP 邮编和联系电话均为必填项。姓名与完整地址保存到 `shipping_addresses` 和下单时的 `address_snapshot`，订单页和管理页读取快照。

前端 `src/constants/shipping-address-rules.json` 与后端 `data/shipping-address-rules.json` 保存离线地区校验元数据，不在运行时向第三方发送用户地址。Apache-2.0 许可证分别保存在 `public/licenses/libaddressinput.txt`、后端 `data/LICENSE.libaddressinput`。

## 运费与全局优惠设置

管理员在「手办管理 → 运费设置」配置每笔 CUTE 套件订单的美元运费（含美国 DDP 关税与清关），允许设为 0（免运费），最多两位小数。`GET/PATCH /api/figure/models/shipping` 要求管理员权限；保存时带 `expected_version`，冲突后刷新设置。运费不参与全局手办优惠。

公开型号列表和创建订单读取同一配置；下单提交 `expected_shipping_fee` 与 `global_discount_version`，若已变化则返回 `figure_shipping_changed` 或 `figure_discount_changed`，页面自动刷新最新价格和运费，用户确认后再次下单。已有订单继续使用保存的运费与折扣率。

## Stripe 结账、Webhook 与人工审核

订单页「立即支付」与下单抽屉「购买」均通过 Stripe Checkout 完成支付。前端先同步打开弹窗，再请求 `POST /api/orders/{id}/create-checkout-session`，由服务端校验库存预留、美国收货地址快照和金额后创建托管的 Stripe Checkout Session（锁定 `payment_intent_data[shipping]` 为站内保存的美国收货地址快照），返回受信任的 `https://checkout.stripe.com/...` 跳转地址。

支付完成后，服务端同时支持窗口关闭后的 `POST /api/orders/{id}/pay` 主动核验与 `POST /api/webhooks/stripe` 异步签名事件确认，幂等更新订单状态并记录 `stripe_checkout_session_id`、`stripe_payment_intent_id` 和 `stripe_charge_id`。已支付订单可在订单页下载包含 `EntropyDrop LLC` 注册主体、怀俄明州注册地址、Stripe 凭据及上海发货/美国 DDP 履约说明的 PDF 收据。

付款后新打印订单进入 `awaiting_review`。管理员在 `/figure/manage` 勾选核查确认后通过审核，按「待生产 → 生产中 → 已发货 → 已完成」流转；发货时填写承运商（`shipping_carrier`）与物流单号（`tracking_number`），服务端发送站内信并将承运商与单号同步至对应的 Stripe PaymentIntent。若审核拒绝，必须填写用户可见原因，服务端通过 Stripe Refunds API 发起整单原路全额退款并恢复库存，后台对账任务定期同步待确认退款状态。
