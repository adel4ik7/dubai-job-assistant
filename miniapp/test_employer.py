import unittest
from employer import extract_employer

class EmployerTests(unittest.TestCase):
    def test_explicit_names(self):
        for text,expected in [('Company: Acme Hospitality','Acme Hospitality'),('Employer: Example LLC','Example LLC'),('Компания: Ромашка','Ромашка'),('Hyatt Regency Phuket Resort is Hiring !!','Hyatt Regency Phuket Resort'),('We Are Hiring | Al Khoory Hotels, Dubai','Al Khoory Hotels'),('Teyseer Services Company a','Teyseer Services Company'),('Arco Interiors LLC','Arco Interiors LLC'),('WE ARE HIRING | ROOM ATTENDANT\nAl Khoory Hotels, Dubai is looking for dedicated individuals.','Al Khoory Hotels'),('Marriott Hotel Production City is looking for a professional Bell Boy.','Marriott Hotel Production City')]:
            with self.subTest(text=text):self.assertEqual(extract_employer(text),expected)
    def test_no_inference_from_email_channels_or_generic_statements(self):
        for text in ['careers@orijinsgroup.ae','Telegram channel\nJobs in Dubai','We are hiring!\nWaiter','A leading company is hiring','Company: Confidential','Company offers:\nAccommodation','Duty meals provided by the company:','Catering company','Our client is hiring','Company: https://example.com','WE ARE HIRING | ROOM ATTENDANT','Company-Sponsored Visa','Resident Manager or Resort',"Grow with us at the World's Tallest Hotel",'We Are Hiring! | Join Our Team in Fujairah','FURNITURE LLC','Technical Service LLC','Georgian Restaurant']:
            with self.subTest(text=text):self.assertEqual(extract_employer(text),'')

if __name__=='__main__':unittest.main()
