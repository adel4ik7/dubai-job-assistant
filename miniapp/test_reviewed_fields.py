import unittest
from reviewed_fields import caption_positions, reviewed_fields, fingerprint, heading

class ReviewedFieldsTests(unittest.TestCase):
    def test_bilingual_list_uses_original_positions_once(self):
        self.assertEqual(caption_positions('Dubai\nPositions:\n-Barista / Juicer\n-Commis Chef\n-Chef de Partie\n\nSend your CV\nВакансии:\n-Бариста\n-Повар'),['Barista / Juicer','Commis Chef','Chef de Partie'])
        self.assertEqual(caption_positions('Вакансии:\n— Повар\n— Официант\n\nТребования:'),['Повар','Официант'])
        self.assertEqual(caption_positions('Positions:\n- Chef\n- Chef\n- Other positions'),['Chef'])
        self.assertEqual(caption_positions('Нужен человек с опытом работы поваром\nКомпания: Example'),[])
    def test_source_change_invalidates_review_and_never_changes_salary_or_contacts(self):
        row={'id':1,'source_url':'https://t.me/example/1','raw_text':'raw','combined_text':'raw OCR','ocr_text':'OCR'}
        record={'id':1,'fingerprint':fingerprint(row['source_url'],'raw','raw OCR'),'company':'Verified Hotel','positions':['Chef'],'salaryMin':9000,'email':'invented@example.ae'}
        self.assertEqual(reviewed_fields(row,{'1':record}),{'company':'Verified Hotel','positions':['Chef']})
        self.assertEqual(reviewed_fields({**row,'combined_text':'changed'},{'1':record}),{})
        self.assertEqual(reviewed_fields({**row,'source_url':'https://t.me/example/2'},{'1':record}),{})
        self.assertEqual(reviewed_fields(row,{'1':{**record,'discard':True}}),{'discard':True})
    def test_heading_preserves_full_role_list_separately(self):
        self.assertEqual(heading(['Chef','Waiter','Barista','Driver']),'Chef · Waiter · Barista · +1')

if __name__=='__main__':unittest.main()
