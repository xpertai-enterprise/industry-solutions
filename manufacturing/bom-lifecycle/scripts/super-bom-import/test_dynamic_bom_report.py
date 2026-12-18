"""Neutral automotive input builder for the import contract regression suite."""
import json
import tempfile
import unittest
from pathlib import Path
from convert_dynamic_bom_report import convert

class DynamicReportTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.source = Path(self.temp.name) / 'AUTO-MOTOR-001.xls'
        self.output = Path(self.temp.name) / 'output'
        self.profile_path = Path(__file__).with_name('dynamic-bom-profile-v1.json')
        self.profile = json.loads(self.profile_path.read_text())

    def row(self, level=1, parent='AUTO-MOTOR-001', material='AUTO-PART-001'):
        main = [''] * 127
        for index, value in {1: 'AUTO-MOTOR-001', 3: str(level), 5: '1', 6: str(level),
                             10: parent, 13: '汽车驱动电机 功率: 20kW', 18: str(level * 10),
                             19: material, 20: '汽车轴承 内径: 20mm', 21: '1', 22: 'EA',
                             23: 'PLANT-001', 26: 'ORDER-001', 27: '10', 28: 'WORK-001',
                             29: 'ROH'}.items():
            main[index] = value
        return main, [''] * 18

    def write(self, rows):
        preamble = ['汽车 BOM 测试报表', '', '', '\t'.join(self.profile['headers']['main']),
                    '\t'.join(self.profile['headers']['tail']), '']
        lines = preamble + ['\t'.join(segment) for row in rows for segment in row]
        self.source.write_bytes(b'\xff\xfe' + ('\r\n'.join(lines) + '\r\n').encode('utf-16le'))

    def run_conversion(self):
        return convert(self.source, self.output, self.profile_path)
