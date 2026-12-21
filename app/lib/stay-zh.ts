import { BOOKING_REF_PREFIX } from '@/lib/brand'
// lib/stay-zh — the guest check-in flow in Simplified Chinese.
//
// Keyed on the ENGLISH string rather than on an invented id, so the 242 call
// sites in app/stay/page.tsx did not have to change: `t(en, th)` looks the
// Chinese up here when the guest has chosen 中文. A missing key falls back to
// the English it was keyed on, which is the honest failure — a guest sees a
// language they may not read rather than a blank where a button should be.
//
// Strings that interpolate a value ("Guest ${n}") cannot be keyed this way,
// because by the time t() runs the number is already in the string. Those pass
// their Chinese as a third argument at the call site instead.
//
// Simplified, not Traditional: the guests this was added for arrive from
// mainland China. Traditional readers can read it; the reverse is less true.
export const STAY_ZH: Record<string, string> = {
  // ── Frame ────────────────────────────────────────────────────────────
  'Step': '步骤',
  'Back': '返回',
  'Continue': '继续',
  'Loading…': '加载中…',
  'Searching…': '搜索中…',
  'Processing…': '处理中…',
  'Clear': '清除',
  'Open': '打开',
  'Copied': '已复制',
  'Start': '开始',
  'or': '或',

  // ── Landing ──────────────────────────────────────────────────────────
  'Sawadee · Welcome': '萨瓦迪 · 欢迎光临',
  'Welcome to': '欢迎入住',
  'How may we assist you today?': '请选择您需要的服务',
  'Have a reservation': '已有预订',
  'Check in': '办理入住',
  'No booking yet': '尚未预订',
  'Walk-in · book now': '现场入住 · 立即预订',
  'Need assistance?': '需要帮助？',

  // ── Wi-Fi ────────────────────────────────────────────────────────────
  'Wi-Fi': '无线网络',
  'Network': '网络名称',
  'Password': '密码',
  'Password copied': '密码已复制',
  'Copy password': '复制密码',
  'Then open your Wi-Fi settings, choose this network and paste the password.':
    '然后打开手机的无线网络设置，选择该网络并粘贴密码。',
  'Open your Wi-Fi settings and choose this network.':
    '打开手机的无线网络设置并选择该网络。',

  // ── Find booking ─────────────────────────────────────────────────────
  'Check-in': '办理入住',
  'Find your': '查找您的',
  'booking': '预订',
  'Enter your booking number, or find it with your name and arrival date.':
    '请输入预订编号，或使用姓名和入住日期查找。',
  'Booking number': '预订编号',
  'Our booking number, or the confirmation code from Booking.com / Airbnb. Booked on Trip.com or Agoda? Use your name and arrival date below — their number is different from ours.':
    '可填写我们的预订号，或 Booking.com / Airbnb 的确认码。通过 Trip.com 或 Agoda 预订的客人请使用下方的姓名和入住日期查找 —— 他们提供的编号与我们的不同。',
  'Name used for the booking': '预订时使用的姓名',
  'Arrival date': '入住日期',
  'The name exactly as it appears on your booking.': '请填写与预订完全一致的姓名。',
  'Use booking number': '改用预订编号',
  'Find by name + arrival date': '用姓名 + 入住日期查找',
  [`e.g. ${BOOKING_REF_PREFIX}00021`]: `例如 ${BOOKING_REF_PREFIX}00021`,
  'For Trip.com / Agoda bookings': '适用于 Trip.com / Agoda 的预订',
  'Please enter your booking number': '请输入预订编号',
  'Please enter your name and arrival date': '请输入姓名和入住日期',

  // ── Confirm booking ──────────────────────────────────────────────────
  'Confirm your': '确认您的',
  'Please review your stay details before continuing.': '请先核对您的入住信息，然后继续。',
  'You are already checked in — no need to fill anything in again.':
    '您已完成入住，无需重复填写。',
  'Last 4 of your ID / passport': '证件 / 护照号后 4 位',
  'The document you uploaded at check-in — this keeps your door code private.':
    '即您入住时上传的证件 —— 用于保护您的门锁密码。',
  'Guest name': '客人姓名',
  'Check-out': '退房',
  'Room / bed': '房间 / 床位',
  'Booked via': '预订渠道',
  'Confirmation no.': '确认编号',
  'Total': '总计',
  'Balance due': '应付余额',
  'Paid': '已付款',
  'Payment due': '待付款',
  'fully paid': '已全额付清',
  'payable at the final step': '将在最后一步支付',
  'View my codes': '查看我的密码',
  'Confirm & continue': '确认并继续',

  // ── Identity ─────────────────────────────────────────────────────────
  'Identity': '身份',
  'verification': '验证',
  'Thai immigration law (TM-30) requires a photo of your passport or ID card. Your information is stored securely.':
    '根据泰国移民法（TM-30）规定，需拍摄您的护照或身份证照片。您的信息将被安全保存。',
  'Thai national ID card': '泰国身份证',
  'Thai ID card': '泰国身份证',
  'passport': '护照',
  'Captured': '已拍摄',
  'Required · for TM-30 registration': '必填 · 用于 TM-30 登记',
  'Take a photo and we’ll fill it in automatically.': '拍照后系统会自动填写信息。',
  'Take a photo and we’ll fill in your details automatically.': '拍照后系统会自动填写您的信息。',
  'Reading your document…': '正在识别证件…',
  'Filled from your photo — please check it’s correct.': '已根据照片自动填写 —— 请核对是否正确。',
  'Foreign guests must use a passport (not an ID card). Please photograph your passport.':
    '外籍客人必须使用护照（不能使用身份证）。请拍摄您的护照。',
  'Full name': '姓名',
  'As shown on your ID card': '与身份证一致',
  'As shown in your passport': '与护照一致',
  'National ID number (13 digits)': '身份证号码（13 位）',
  'Passport number': '护照号码',
  'Nationality': '国籍',
  'Type to search — country or code': '输入搜索 —— 国家名称或代码',
  'No match — try the 3-letter code': '未找到 —— 请尝试输入 3 位字母代码',
  'Please enter your full name': '请输入您的姓名',
  'Please enter every guest’s full name': '请输入每位客人的姓名',
  'Please enter the guest name': '请输入客人姓名',
  'Please enter your phone number': '请输入手机号码',
  'That phone number looks too short': '手机号码位数不足',
  'Please enter your email': '请输入电子邮箱',
  'That email doesn’t look right': '电子邮箱格式不正确',
  'Phone number *': '手机号码 *',
  'Email *': '电子邮箱 *',
  '* Required — your door code and booking confirmation are sent to these.':
    '* 必填 —— 门锁密码和预订确认将发送至此。',

  // ── Guests ───────────────────────────────────────────────────────────
  'Guests staying': '入住人数',
  'How many people are staying on this reservation?': '本次预订共有多少人入住？',
  'Every guest must be registered.': '每位客人都必须登记。',
  'Guest': '客人',
  'Guests': '客人',
  'details': '信息',
  'Guest 1': '客人 1',
  'Lead guest only — Thai law (TM-30) requires an ID photo. Your information is stored securely.':
    '仅需主要客人 —— 泰国法律（TM-30）要求提供证件照片。您的信息将被安全保存。',

  // ── Walk-in ──────────────────────────────────────────────────────────
  'Walk-in': '现场入住',
  'Plan your': '安排您的',
  'stay': '住宿',
  'No reservation required — select your dates and number of guests.':
    '无需预订 —— 请选择日期和入住人数。',
  'Nights': '晚数',
  'from 15:00': '15:00 起',
  'Select a room': '选择房间',
  'Please select a bed or room': '请选择床位或房间',
  'Select your': '选择您的',
  'room': '房间',
  'Please select an available bed or room · odd numbers are lower bunks.':
    '请选择可入住的床位或房间 · 单号为下铺。',
  'night/bed': '每晚 / 每床',
  'free': '空闲',
  'You': '您',
  'Taken': '已占用',
  'Lower': '下铺',
  'Upper': '上铺',
  'Fully booked': '已订满',
  'night': '晚',
  'nights': '晚',
  'Room': '房间',
  'Price summary': '费用明细',

  // ── Payment ──────────────────────────────────────────────────────────
  'Pay': '支付',
  'Payment': '付款',
  'Complete your': '完成您的',
  'payment': '付款',
  'received': '已收到',
  'confirmed': '已确认',
  'Payment received': '已收到付款',
  'Amount due': '应付金额',
  'Payment confirmed — one final step before your access codes.':
    '付款已确认 —— 再完成一步即可获取门锁密码。',
  'Pay securely to receive your access codes.': '完成安全支付后即可获取门锁密码。',
  'You will be taken to our secure payment page. Your access codes appear automatically once the payment clears.':
    '系统将跳转至安全支付页面。付款成功后，门锁密码会自动显示。',
  'Online payment is temporarily unavailable — please contact our staff to complete your check-in.':
    '在线支付暂时无法使用 —— 请联系我们的工作人员完成入住。',
  'Opening the payment page…': '正在打开支付页面…',
  'Could not open the payment page': '无法打开支付页面',
  'Connection failed — please try again': '连接失败 —— 请重试',

  // ── House rules ──────────────────────────────────────────────────────
  'House': '入住',
  'rules': '规则',
  'Please review and sign — for the comfort of all our guests.':
    '请阅读并签名 —— 为了所有客人的舒适。',
  'Quiet hours 22:00–08:00': '安静时段 22:00–08:00',
  'Please take calls in the common area': '请到公共区域接听电话',
  'No smoking indoors': '室内禁止吸烟',
  'Including e-cigarettes': '包括电子烟',
  'Your door PIN expires at check-out': '门锁密码将在退房时失效',
  'Keep your codes private': '请妥善保管您的密码',
  'Please do not share your door PIN or key-box code': '请勿将门锁密码或钥匙箱密码告知他人',
  'Respect fellow guests': '尊重其他客人',
  'No harassment or discrimination': '禁止骚扰或歧视行为',
  'Digital signature': '电子签名',
  'Please sign here with your finger': '请用手指在此签名',
  'Please accept the house rules to continue': '请先同意入住规则才能继续',
  'I have read and accept the house rules and acknowledge the Privacy Notice. I understand that my personal data and ID document photo will be used for the official guest register (Ror.Ror.4) and the TM.30 immigration report to Thai authorities as required by law.':
    '本人已阅读并同意入住规则，并知悉隐私声明。本人理解，根据泰国法律规定，我的个人信息及证件照片将用于官方旅客登记簿（Ror.Ror.4）以及向泰国主管机关提交的 TM.30 移民报告。',
  'Read the Privacy Notice': '阅读隐私声明',
  'Receive access codes': '获取门锁密码',

  // ── Done ─────────────────────────────────────────────────────────────
  'complete': '完成',
  'MAIN DOOR PIN': '大门密码',
  'Main door PIN': '大门密码',
  'Main door PIN · being activated': '大门密码 · 正在启用',
  'Our team is activating this code right now. If the door does not open yet, message us and we will enable it immediately.':
    '我们的团队正在启用该密码。若门尚未打开，请联系我们，我们会立即为您开通。',
  'Door PIN on its way': '门锁密码即将发送',
  'Your check-in is complete. The door PIN needs to be issued by our team — we have already been notified and will send it to you right away. Please message us if you are waiting at the door.':
    '您已完成入住。门锁密码需由我们的团队发放 —— 我们已收到通知，会立即发送给您。若您正在门口等候，请与我们联系。',
  'Message us on WhatsApp': '通过 WhatsApp 联系我们',
  'Booking confirmed': '预订已确认',
  'This is an advance booking — we’ve emailed your confirmation. Your door PIN is issued the day before you arrive.':
    '这是一笔提前预订 —— 确认函已发送到您的邮箱。门锁密码将在您入住前一天发放。',
  'Your door PIN is issued the day before you arrive.': '门锁密码将在您入住前一天发放。',
  'Key box no.': '钥匙箱编号',
  'Box code': '钥匙箱密码',
  '🔑 When you check out, please return the key and keycard to the same key box you took them from.':
    '🔑 退房时，请将钥匙和房卡放回原来的钥匙箱。',
  'Next steps': '接下来',
  'Your stay pass': '您的入住通行证',
  'Open this link any time during your stay — codes, key box, Wi-Fi and house rules, always up to date.':
    '入住期间可随时打开此链接 —— 门锁密码、钥匙箱、无线网络和入住规则，始终保持最新。',
  'Link copied': '链接已复制',
  'Copy link': '复制链接',
  'Tip: save the slip below or take a screenshot of this page so you don’t lose your codes.':
    '提示：请保存下方凭条或截图保存本页面，以免遗失密码。',
  'Save image': '保存图片',
  'Thai citizen': '泰国公民',
  'National ID card': '使用身份证',
  'Foreigner': '外国人',
  'Passport': '使用护照',
  'guest': '位',
  'guests': '位',
}
