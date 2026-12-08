/**
 * 工具页（原分析页）：功能卡片入口。
 * 无文档时仍可进入各页查看引导（AlignPage / EnzymePage 自己处理空态）。
 */
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import CloudUploadIcon from '@mui/icons-material/CloudUpload';
import CompareArrowsIcon from '@mui/icons-material/CompareArrows';
import CodeIcon from '@mui/icons-material/Code';
import ContentCutIcon from '@mui/icons-material/ContentCut';
import ViewColumnIcon from '@mui/icons-material/ViewColumn';
import ViewModuleIcon from '@mui/icons-material/ViewModule';
import Box from '@mui/material/Box';
import ButtonBase from '@mui/material/ButtonBase';
import Typography from '@mui/material/Typography';
import type { ReactNode } from 'react';

import { t } from '../../i18n';
import { gpT } from '../../i18n/gp';
import { useDocStore } from '../../store/docStore';
import { useUiStore, type SubPageId } from '../../store/uiStore';
import { useThemeMode } from '../../theme/ThemeProvider';
import { tokensFor } from '../../theme/tokens';
import TopBar from '../components/TopBar';
import {
  CodonBarIcon,
  DpniIcon,
  EpTubeIcon,
  LigationIcon,
  MethylIcon,
  PrimerIcon,
} from '../components/ToolIcons';

interface CardDef {
  page: SubPageId;
  icon: ReactNode;
  title: string;
  body: string;
}

/** 分析页 */
export function AnalyzePage(): JSX.Element {
  const { resolvedMode } = useThemeMode();
  const tokens = tokensFor(resolvedMode);
  const doc = useDocStore((state) => state.current);
  const goSubPage = useUiStore((state) => state.goSubPage);
  // 订阅语言，新增卡片的 gpT 文案随语言切换重渲染
  useUiStore((state) => state.language);

  /** 序列分析：需要当前打开的序列才能使用 */
  const sequenceCards: CardDef[] = [
    {
      page: 'plannotate',
      icon: <CloudUploadIcon />,
      title: gpT('gp.plann.card.title', '在线深度注释（pLannotate）', 'Online deep annotation (pLannotate)'),
      body: gpT(
        'gp.plann.card.body',
        '上传序列到 pLannotate 网页，再把结果 CSV 导回本应用',
        'Upload to the pLannotate website, then import its CSV back',
      ),
    },
    {
      page: 'enzyme',
      // 与图谱页「酶切位点」一致，直接用 MUI 剪刀图标
      icon: <ContentCutIcon />,
      title: t('enzyme.title'),
      body: t('enzyme.trackHint'),
    },
    {
      page: 'align',
      icon: <CompareArrowsIcon />,
      title: t('align.title'),
      body:
        doc === null
          ? t('align.noDoc')
          : gpT(
              'gp.align.card.body',
              '一次导入多个 FASTA / AB1 测序文件，与当前文件逐条比对',
              'Import multiple FASTA / AB1 sequencing files and align each to the current file',
            ),
    },
    {
      page: 'orf',
      icon: <CodeIcon />,
      title: t('orf.title'),
      body: t('orf.body'),
    },
    {
      page: 'methyl',
      icon: <MethylIcon />,
      title: gpT('gp.methyl.title', '甲基化位点预测', 'Methylation Site Prediction'),
      body: gpT(
        'gp.methyl.card.body',
        'dam / dcm / EcoBI / EcoKI / CpG：预测位点、序列高亮与线性图谱标记',
        'dam / dcm / EcoBI / EcoKI / CpG: sites, highlighted bases and linear map marks',
      ),
    },
    {
      page: 'codon',
      icon: <CodonBarIcon />,
      title: gpT('gp.codon.card.title', '密码子使用频率表', 'Codon Usage Table'),
      body: gpT(
        'gp.codon.card.body',
        '仅统计 CDS 注释中的密码子使用频率与 RSCU',
        'Codon usage & RSCU from CDS annotations only',
      ),
    },
  ];

  /** 通用工具：不依赖打开的序列 */
  const generalCards: CardDef[] = [
    {
      page: 'primer',
      icon: <PrimerIcon />,
      title: t('primer.title'),
      body: t('primer.needRegion'),
    },
    {
      page: 'multialign',
      icon: <ViewColumnIcon />,
      title: gpT('gp.multi.title', '多序列比对', 'Multi-sequence alignment'),
      body: gpT(
        'gp.multi.card.body',
        '仅导入 FASTA，多条序列分别与当前文件（或自定义模板）比对',
        'Import FASTA only; each sequence is aligned to the current file (or a custom template)',
      ),
    },
    {
      page: 'aacode',
      icon: <ViewModuleIcon />,
      title: gpT('gp.aacode.card.title', '氨基酸编码表', 'Amino Acid Code Table'),
      body: gpT('gp.aacode.card.body', '单字母/三字母/密码子/分子量/等电点速查', 'Letter / 3-letter / codons / MW / pI reference'),
    },
    {
      page: 'gibson',
      icon: <LigationIcon />,
      title: gpT('gp.gibson.title', '连接反应计算器', 'Ligation Calculator'),
      body: gpT(
        'gp.gibson.card.body',
        'Gibson / T4 连接酶：按摩尔比算片段与载体的加样体积',
        'Gibson / T4 ligase: volumes for fragments + vector at a given molar ratio',
      ),
    },
    {
      page: 'digest',
      icon: <EpTubeIcon />,
      title: gpT('gp.digest.title', '酶切反应计算器', 'Digestion Reaction Calculator'),
      body: gpT(
        'gp.digest.card.body',
        '按模板量与总体积计算 10× Buffer、各酶加样量与补水，并提示甘油风险',
        'Buffer, enzyme volumes and water for a given template and total volume',
      ),
    },
    {
      page: 'dpni',
      icon: <DpniIcon />,
      title: gpT('gp.dpni.title', 'DpnI 酶量计算器', 'DpnI Amount Calculator'),
      body: gpT(
        'gp.dpni.card.body',
        '按模板量、酶浓度与酶量比计算加入体积',
        'Volume to add from template amount, enzyme concentration and units per μg',
      ),
    },
  ];

  /** 卡片组：标题 + 卡片列表（与设置页的分组样式一致） */
  const renderGroup = (title: string, cards: CardDef[]): JSX.Element => (
    <Box>
      <Typography sx={{ fontSize: 12, color: tokens.text.secondary, px: 0.5, mb: 0.75 }}>
        {title}
      </Typography>
      <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
        {cards.map((card) => (
          <ButtonBase
            key={card.page}
            onClick={() => goSubPage(card.page)}
            sx={{
              display: 'flex',
              alignItems: 'center',
              gap: 1.5,
              width: '100%',
              minHeight: 76,
              p: 2,
              borderRadius: 2,
              bgcolor: tokens.bg.surface,
              border: `1px solid ${tokens.border}`,
              textAlign: 'left',
              justifyContent: 'flex-start',
            }}
          >
            <Box
              sx={{
                flex: '0 0 auto',
                width: 44,
                height: 44,
                borderRadius: 2,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                bgcolor: `${tokens.primary}1A`,
                color: tokens.primary,
              }}
            >
              {card.icon}
            </Box>
            <Box sx={{ flex: '1 1 auto', minWidth: 0 }}>
              <Typography sx={{ fontSize: 15, fontWeight: 600 }}>{card.title}</Typography>
              <Typography
                sx={{
                  fontSize: 12,
                  color: tokens.text.secondary,
                  mt: 0.25,
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {card.body}
              </Typography>
            </Box>
            <ChevronRightIcon sx={{ color: tokens.text.secondary, flex: '0 0 auto' }} />
          </ButtonBase>
        ))}
      </Box>
    </Box>
  );

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%', bgcolor: tokens.bg.canvas }}>
      <TopBar title={t('nav.analyze')} subtitle={doc?.name} />

      <Box sx={{ flex: '1 1 auto', overflowY: 'auto', px: 2, py: 2, display: 'flex', flexDirection: 'column', gap: 2 }}>
        {renderGroup(gpT('gp.tools.sequence', '序列分析', 'Sequence analysis'), sequenceCards)}
        {renderGroup(gpT('gp.tools.general', '通用工具', 'General tools'), generalCards)}
      </Box>
    </Box>
  );
}

export default AnalyzePage;
