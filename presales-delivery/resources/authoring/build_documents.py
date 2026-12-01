"""从同一份 Markdown 生成顾问可读的 Word 资料；不调用模型、不改写正文。"""
from pathlib import Path
import argparse
import re
from docx import Document
from docx.shared import Inches, Pt, RGBColor
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.enum.table import WD_TABLE_ALIGNMENT, WD_CELL_VERTICAL_ALIGNMENT
from docx.oxml import OxmlElement
from docx.oxml.ns import qn


ROOT = Path(__file__).resolve().parent


def font(style, size, bold=False):
    style.font.name = 'Hiragino Sans GB'
    style.font.size = Pt(size)
    style.font.bold = bold
    style.font.color.rgb = RGBColor(0, 0, 0)
    fonts = style.element.get_or_add_rPr().get_or_add_rFonts()
    for key in ['ascii', 'hAnsi', 'eastAsia']:
        fonts.set(qn('w:' + key), 'Hiragino Sans GB')
    for key in ['asciiTheme', 'hAnsiTheme', 'eastAsiaTheme', 'cstheme']:
        fonts.attrib.pop(qn('w:' + key), None)
    color = style.element.get_or_add_rPr().find(qn('w:color'))
    if color is not None:
        color.attrib.pop(qn('w:themeColor'), None)
    ppr = style.element.find(qn('w:pPr'))
    if ppr is not None:
        for border in list(ppr.findall(qn('w:pBdr'))):
            ppr.remove(border)


def set_cell(cell, text, header=False):
    cell.text = text
    cell.vertical_alignment = WD_CELL_VERTICAL_ALIGNMENT.CENTER
    props = cell._tc.get_or_add_tcPr()
    margins = OxmlElement('w:tcMar')
    for edge, val in [('top', 100), ('bottom', 100), ('left', 130), ('right', 130)]:
        el = OxmlElement('w:' + edge)
        el.set(qn('w:w'), str(val))
        el.set(qn('w:type'), 'dxa')
        margins.append(el)
    props.append(margins)
    if header:
        fill = OxmlElement('w:shd')
        fill.set(qn('w:fill'), 'EAECEF')
        props.append(fill)
    for p in cell.paragraphs:
        p.style = 'Table Text'
        for run in p.runs:
            run.bold = header


def build(name, output):
    doc = Document()
    section = doc.sections[0]
    section.page_width, section.page_height = Inches(8.5), Inches(11)
    section.top_margin, section.bottom_margin = Inches(.75), Inches(.7)
    section.left_margin = section.right_margin = Inches(.82)
    section.header_distance = section.footer_distance = Inches(.3)
    for style_name, size, bold in [('Normal', 11, False), ('Title', 27, True),
                                   ('Heading 1', 16, True), ('Heading 2', 12, True),
                                   ('Subtitle', 11, False), ('Header', 8.5, False), ('Footer', 8.5, False)]:
        font(doc.styles[style_name], size, bold)
    normal = doc.styles['Normal'].paragraph_format
    normal.line_spacing = 1.25
    normal.space_after = Pt(9)
    for s in ['Heading 1', 'Heading 2']:
        doc.styles[s].paragraph_format.space_before = Pt(16)
        doc.styles[s].paragraph_format.space_after = Pt(8)
        doc.styles[s].paragraph_format.keep_with_next = True
    doc.styles['Title'].paragraph_format.space_before = Pt(16)
    doc.styles['Title'].paragraph_format.space_after = Pt(14)
    style = doc.styles.add_style('Table Text', 1)
    font(style, 10.5)
    style.paragraph_format.line_spacing = 1.2
    style.paragraph_format.space_after = Pt(0)
    doc.styles['Normal'].paragraph_format.widow_control = True
    sample = '示范' in name
    header = section.header.paragraphs[0]
    header.text = '项目工时协同  /  售前方案示范' if sample else '软件项目售前方案  /  编写参考'
    header.style = 'Header'
    footer = section.footer.paragraphs[0]
    footer.style = 'Footer'
    footer.alignment = WD_ALIGN_PARAGRAPH.RIGHT
    footer.add_run(('示范资料 · 非项目承诺' if sample else '参考标准 · 未经企业核准') + '     ')
    field = OxmlElement('w:fldSimple')
    field.set(qn('w:instr'), 'PAGE')
    footer._p.append(field)
    lines = (ROOT / (name + '.md')).read_text().splitlines()
    i = 0
    page_markers = 0
    while i < len(lines):
        line = lines[i].strip()
        if not line:
            i += 1
            continue
        if line == '<!-- page -->':
            page_markers += 1
            # Markdown 的章节分组不直接变成纸面分页，由段落与重复表头自然续页。
            i += 1
            continue
        if line.startswith('|'):
            rows = []
            while i < len(lines) and lines[i].strip().startswith('|'):
                row = [c.strip() for c in lines[i].strip().strip('|').split('|')]
                if not all(re.fullmatch(r':?-+:?', c) for c in row):
                    rows.append(row)
                i += 1
            table = doc.add_table(rows=0, cols=len(rows[0]))
            table.alignment = WD_TABLE_ALIGNMENT.CENTER
            table.autofit = False
            widths = [.31, .69] if len(rows[0]) == 2 else [.24, .35, .41]
            for col, frac in zip(table.columns, widths):
                col.width = Inches(6.86 * frac)
            borders = OxmlElement('w:tblBorders')
            for edge in ['top', 'left', 'bottom', 'right', 'insideH', 'insideV']:
                el = OxmlElement('w:' + edge)
                for k, v in [('val', 'single'), ('sz', '4'), ('color', 'D9D9D9')]:
                    el.set(qn('w:' + k), v)
                borders.append(el)
            table._tbl.tblPr.append(borders)
            for ri, row in enumerate(rows):
                cells = table.add_row().cells
                for ci, value in enumerate(row):
                    cells[ci].width = Inches(6.86 * widths[ci])
                    set_cell(cells[ci], value, ri == 0)
                trpr = table.rows[-1]._tr.get_or_add_trPr()
                trpr.append(OxmlElement('w:cantSplit'))
                if ri == 0:
                    trpr.append(OxmlElement('w:tblHeader'))
            doc.add_paragraph().paragraph_format.space_after = Pt(0)
            continue
        if line.startswith('# '):
            doc.add_paragraph(line[2:], 'Title')
        elif line.startswith('## '):
            doc.add_paragraph(line[3:], 'Heading 1')
        elif line.startswith('### '):
            doc.add_paragraph(line[4:], 'Heading 2')
        else:
            doc.add_paragraph(line)
        i += 1
    doc.core_properties.title = lines[0][2:]
    doc.core_properties.subject = '售前方案写作参考' if not sample else '售前方案完整示范'
    doc.core_properties.author = '售前方案 App'
    doc.core_properties.comments = '由同目录 Markdown 确定性生成；示范内容不得作为当前项目事实。'
    doc.save(output / (name + '.docx'))


if __name__ == '__main__':
    parser = argparse.ArgumentParser()
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    args.output.mkdir(parents=True, exist_ok=True)
    for stem in ['售前方案编写标准', '项目工时协同售前方案示范']:
        build(stem, args.output)
