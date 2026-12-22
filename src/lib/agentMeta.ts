import {
  CalendarClock,
  ClipboardCheck,
  Compass,
  FilePenLine,
  FileSignature,
  Library,
  Scale,
  ScanSearch,
  ScanText,
  Shield,
  type LucideIcon,
} from 'lucide-react';
import type { AgentDescriptor, AgentId } from '../types/legal.ts';

export const AGENT_ICONS: Record<AgentId, LucideIcon> = {
  orchestrator: Compass,
  case_analysis: ScanSearch,
  defense_strategy: Shield,
  research: Library,
  ocr: ScanText,
  deadline: CalendarClock,
  drafting: FilePenLine,
  contract_review: FileSignature,
  petition_evaluator: ClipboardCheck,
  legal_review: Scale,
};

export interface AgentWorkflowGroup {
  id: 'strategy' | 'research' | 'drafting';
  title: string;
  subtitle: string;
  agentIds: AgentId[];
}

export const AGENT_GROUPS: AgentWorkflowGroup[] = [
  {
    id: 'strategy',
    title: '01. التخطيط والتحليل الاستراتيجي',
    subtitle: 'تفكيك النزاع وبناء خطة الدفاع',
    agentIds: ['orchestrator', 'case_analysis', 'defense_strategy'],
  },
  {
    id: 'research',
    title: '02. البحث والمستندات والمواعيد',
    subtitle: 'الاستقصاء التشريعي وقراءة الملفات والمدد',
    agentIds: ['research', 'ocr', 'deadline'],
  },
  {
    id: 'drafting',
    title: '03. الصياغة والعقود والتدقيق',
    subtitle: 'إنتاج المحررات وفحصها واعتماد جودتها',
    agentIds: ['drafting', 'contract_review', 'petition_evaluator', 'legal_review'],
  },
];

export const CLIENT_AGENT_CATALOG: AgentDescriptor[] = [
  {
    id: 'orchestrator',
    nameAr: 'المنسق القانوني العام',
    nameEn: 'Legal Orchestrator',
    specialty: 'تحليل استراتيجي للنزاع، تفكيكه لمسائل إجرائية وموضوعية، وتنسيق خطة عمل الوكلاء.',
    permissions: 'تحليل شامل وهندسة مسارات المعالجة القانونية بدون اعتماد نهائي',
  },
  {
    id: 'research',
    nameAr: 'وكيل البحث والتحري التشريعي',
    nameEn: 'Legal Research Agent',
    specialty: 'استقصاء النصوص في التشريعات اليمنية ومطابقة مبادئ المحكمة العليا عبر RAG.',
    permissions: 'الوصول للمكتبة القانونية الموثقة واستخراج النصوص المعتمدة بمصادرها',
  },
  {
    id: 'drafting',
    nameAr: 'وكيل الصياغة القضائية الرفيعة',
    nameEn: 'Legal Drafting Agent',
    specialty: 'صياغة لوائح الدعاوى، المذكرات الجوابية، ومذكرات الاستئناف والنقض بأسلوب قضائي يمني.',
    permissions: 'إنتاج مسودات قضائية خاضعة لمراجعة واعتماد المحامي',
  },
  {
    id: 'case_analysis',
    nameAr: 'وكيل التكييف وتحليل القضايا',
    nameEn: 'Case Analysis Agent',
    specialty: 'تفكيك وقائع النزاع، التكييف القانوني، تقدير المخاطر، وتوزيع عبء الإثبات.',
    permissions: 'تحليل وقائع النزاع والتقييم الاستشاري لملف القضية',
  },
  {
    id: 'defense_strategy',
    nameAr: 'وكيل استراتيجيات الدفاع والدفوع',
    nameEn: 'Defense Strategy Agent',
    specialty: 'بناء خطة الدفوع الشكلية (المواد 185-186 مرافعات) والدفوع الموضوعية وطلبات الإثبات.',
    permissions: 'صياغة استراتيجيات التقاضي والدفوع للمراجعة والاعتماد',
  },
  {
    id: 'contract_review',
    nameAr: 'وكيل تدقيق وهندسة العقود',
    nameEn: 'Contract Review Agent',
    specialty: 'فحص المخاطر التعاقدية، كشف البنود المجحفة، واقتراح بدائل تحصينية متوازنة.',
    permissions: 'فحص بنود الاتفاقيات وتوليد الصياغات الحمائية المقترحة',
  },
  {
    id: 'ocr',
    nameAr: 'وكيل استخراج الوثائق الذكي',
    nameEn: 'OCR Agent',
    specialty: 'استخراج وتدقيق النصوص العربية من صور المستندات والملفات الممسوحة ضوئياً.',
    permissions: 'تحويل الصور والوثائق إلى نص عربي قانوني منقح',
  },
  {
    id: 'legal_review',
    nameAr: 'وكيل التدقيق اللغوي والشرعي',
    nameEn: 'Legal Review Agent',
    specialty: 'التدقيق النهائي لاتساق الأسانيد مع الوقائع وسلامة المصطلحات الفقهية والقضائية.',
    permissions: 'تدقيق الجودة وإبراز الملاحظات الإلزامية للمحامي',
  },
  {
    id: 'deadline',
    nameAr: 'وكيل المواعيد والإجراءات النظامية',
    nameEn: 'Deadline Agent',
    specialty: 'حساب مواعيد الطعون والإجراءات القضائية وفق قانون المرافعات اليمني ومسافات الطريق.',
    permissions: 'تنبيهات استرشادية للمدد والمواعيد الإجرائية',
  },
  {
    id: 'petition_evaluator',
    nameAr: 'وكيل مقيم العرائض والمذكرات',
    nameEn: 'Petition Evaluator Agent',
    specialty: 'تقييم معياري للعرائض، فحص الأركان الشكلية والموضوعية، ورصد الثغرات.',
    permissions: 'تقييم احترافي وتقديم مسودات تصويبية فورية للمحامي',
  },
];

export const ALL_AGENT_IDS: AgentId[] = CLIENT_AGENT_CATALOG.map((a) => a.id);

export function getAgentShortName(agentId: AgentId): string {
  return CLIENT_AGENT_CATALOG.find((a) => a.id === agentId)?.nameAr || agentId;
}
