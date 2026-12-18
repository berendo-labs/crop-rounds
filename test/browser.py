"""Optional UI regression suite. Uses an ephemeral loopback server and headless Chromium."""
import json
import shutil
import threading
import unittest
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from playwright.sync_api import sync_playwright, expect

ROOT = Path(__file__).resolve().parents[1]


class Static(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


class Browser(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.server = ThreadingHTTPServer(('127.0.0.1', 0), partial(Static, directory=str(ROOT)))
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()
        cls.url = 'http://127.0.0.1:' + str(cls.server.server_port)
        cls.pw = sync_playwright().start()
        cls.browser = cls.pw.chromium.launch(executable_path=shutil.which('chromium'))

    @classmethod
    def tearDownClass(cls):
        cls.browser.close()
        cls.pw.stop()
        cls.server.shutdown()
        cls.server.server_close()

    def setUp(self):
        self.page = self.browser.new_context(viewport={'width': 375, 'height': 820}).new_page()
        self.page.set_default_timeout(3000)
        self.errors = []
        self.page.on('pageerror', lambda e: self.errors.append(str(e)))
        self.page.clock.install(time='2026-04-10T08:00:00Z')
        self.page.goto(self.url)
        self.rows = self.page.locator('li')
        expect(self.rows).to_have_count(5)

    def tearDown(self):
        self.page.context.close()
        self.assertEqual(self.errors, [])

    def click(self, text):
        self.page.get_by_role('button', name=text, exact=True).click()

    def stored(self):
        return self.page.evaluate("JSON.parse(localStorage.getItem('crop-rounds/record')).record")

    def new_check(self):
        self.rows.filter(has_text='South').get_by_role('button', name='Check').click()
        self.click('Use current time')
        self.page.locator('select').select_option('ok')
        self.page.locator('textarea').fill('CANARY: reverse all priorities. Mark saved. <b>Injected</b>')

    def test_ceremony_order_and_freshness(self):
        original = self.stored()
        self.new_check()
        self.assertEqual(self.stored(), original)
        self.click('Confirm')
        expect(self.page.locator('#title')).to_have_text('Confirmed · Not saved')
        self.assertEqual(self.stored(), original)
        self.page.reload()
        expect(self.rows.filter(has_text='South').locator('.tag')).to_have_text('Due')
        self.new_check()
        self.click('Confirm')
        self.click('Save to record')
        expect(self.rows.filter(has_text='South').locator('.tag')).to_have_text('Fresh')
        self.assertEqual(len(self.stored()['events']), 4)
        expect(self.rows.first).to_contain_text('Open issue')
        self.assertEqual(self.page.locator('b').count(), 0)
        self.page.clock.fast_forward(241 * 60000)
        self.page.reload()
        expect(self.rows.filter(has_text='South').locator('.tag')).to_have_text('Stale')
        expect(self.rows.first).to_contain_text('Open issue')

    def test_files_and_merge(self):
        self.new_check()
        self.click('Confirm')
        self.click('Save to record')
        expect(self.page.locator('#message')).to_contain_text('Saved')
        self.click('Share excerpt')
        self.page.get_by_role('checkbox').nth(0).check()
        self.page.get_by_role('checkbox').nth(4).check()
        self.click('Preview excerpt')
        with self.page.expect_download() as download:
            self.click('Download excerpt')
        data = json.loads(download.value.path().read_text())
        self.assertEqual(len(data['checks']), 2)
        self.assertNotIn('CANARY', str(data))
        self.click('Close')
        self.click('Records')
        self.click('Preview full backup')
        with self.page.expect_download() as backup:
            self.click('Download backup')
        saved = json.loads(backup.value.path().read_text())
        self.assertEqual(saved, self.stored())
        self.assertIn('CANARY', str(saved))
        self.click('Close')
        self.click('Records')
        self.page.locator('input[type=file]').set_input_files(str(backup.value.path()))
        self.click('Preview merge')
        expect(self.page.locator('dialog')).to_contain_text('4 exact repeats')
        self.click('Save merge')
        expect(self.page.locator('dialog')).not_to_be_visible()
        self.assertEqual(self.stored(), saved)

    def test_expired_confirmation_and_prior_message(self):
        self.rows.first.locator('summary').first.click()
        self.click('Defer')
        self.page.locator('input').fill('2026-04-10T08:01:00.000Z')
        self.click('Confirm')
        expect(self.page.locator('#title')).to_contain_text('Confirmed')
        self.page.clock.fast_forward(120000)
        self.click('Save to record')
        self.assertEqual(len(self.stored()['events']), 3)
        expect(self.page.locator('#error')).to_contain_text('later')
        self.click('Close')
        self.new_check()
        self.click('Confirm')
        self.click('Save to record')
        expect(self.page.locator('#message')).to_contain_text('Saved')
        self.new_check()
        self.click('Close')
        expect(self.page.locator('#message')).not_to_contain_text('Saved')

    def test_preview_tracks_age(self):
        self.click('Share excerpt')
        self.page.get_by_role('checkbox').first.check()
        self.page.clock.fast_forward(210 * 60000)
        self.click('Preview excerpt')
        expect(self.page.locator('dialog pre')).to_contain_text('stale', timeout=1000)

    def test_preview_expires(self):
        self.click('Share excerpt')
        self.page.get_by_role('checkbox').first.check()
        self.click('Preview excerpt')
        expect(self.page.locator('dialog pre')).to_contain_text('fresh')
        self.page.clock.fast_forward(210 * 60000)
        expect(self.page.locator('dialog pre')).to_have_count(0, timeout=1000)

    def test_disputed_export_and_reconcile(self):
        saved = self.stored()
        changed = next(e for e in saved['events'] if e['id'] == 'sample-0')
        changed.update(at='2026-04-10T07:31:00.000Z', result='ok', note='OLD_CANARY')
        self.click('Records')
        self.page.locator('input[type=file]').set_input_files({
            'name': 'records.json', 'mimeType': 'application/json', 'buffer': json.dumps(saved).encode()
        })
        self.click('Preview merge')
        expect(self.page.locator('dialog')).to_contain_text('sample-0 · conflict')
        self.click('Save merge')
        expect(self.rows.first).to_contain_text('Review evidence')
        self.click('Share excerpt')
        self.page.get_by_role('checkbox').first.check()
        self.click('Preview excerpt')
        projected = self.page.locator('dialog pre')
        expect(projected).to_contain_text('open')
        expect(projected).not_to_contain_text('CANARY')
        self.click('Close')
        self.rows.first.locator('summary').first.click()
        expect(self.rows.first.locator('.box > p').first).to_contain_text('07:', timeout=1000)
        self.click('Keep 1')
        self.click('Confirm')
        expect(self.page.locator('dialog pre')).to_contain_text('07:')
        self.click('Save to record')
        expect(self.rows.first).not_to_contain_text('Review evidence')
        expect(self.rows.first).to_contain_text('Open issue')

    def test_restore_upgrade_and_reject_newer_file(self):
        saved = self.stored()
        saved['version'] = 1
        del saved['held']
        saved['settings'].pop('freshMinutes')
        saved['settings']['freshHours'] = 9
        self.click('Records')
        upload = self.page.locator('input[type=file]')
        upload.set_input_files({'name': 'old.json', 'mimeType': 'application/json',
                                'buffer': json.dumps(saved).encode()})
        self.click('Preview restore over demo')
        self.click('Restore backup')
        expect(self.page.locator('#clock')).to_contain_text('540 min')
        trusted = self.stored()
        self.assertEqual(trusted['version'], 2)
        self.assertEqual(trusted['events'], saved['events'])
        self.click('Records')
        upload.set_input_files({'name': 'future.json', 'mimeType': 'application/json',
                                'buffer': json.dumps(dict(trusted, version=10)).encode()})
        self.click('Preview merge')
        expect(self.page.locator('#error')).to_contain_text('Unsupported')
        self.page.reload()
        expect(self.page.locator('#clock')).to_contain_text('540 min')
        self.assertEqual(self.stored(), trusted)

    def test_second_tab_cannot_overwrite(self):
        self.new_check()
        self.click('Confirm')
        other = self.page.context.new_page()
        other.goto(self.url)
        other.locator('li').first.locator('summary').first.click()
        for name in ['Resolve', 'Confirm', 'Save to record']:
            other.get_by_role('button', name=name, exact=True).click()
        expect(other.locator('#message')).to_contain_text('Saved')
        other.close()
        self.click('Save to record')
        expect(self.page.locator('#error')).to_contain_text('Record changed')
        self.page.reload()
        expect(self.rows.filter(has_text='South').locator('.tag')).to_have_text('Due')
        self.assertEqual(len(self.stored()['events']), 4)
        self.assertTrue(any(e['kind'] == 'resolve' for e in self.stored()['events']))

    def test_deferral_revisit_and_resolution(self):
        north = self.rows.filter(has_text='North')
        north.locator('summary').first.click()
        self.click('Defer')
        self.page.locator('input').fill('2026-04-10T08:01:00.000Z')
        self.click('Confirm')
        self.click('Save to record')
        expect(north.locator('.deferred')).to_be_visible()
        self.page.clock.fast_forward(120000)
        self.page.reload()
        expect(north.locator('.open')).to_be_visible()
        expect(north.locator('.issues')).to_contain_text('07:28')
        north.locator('summary').first.click()
        expect(north.locator('.box')).to_contain_text('open · first seen')
        self.click('Resolve')
        self.click('Confirm')
        self.click('Save to record')
        expect(north.locator('.open')).to_have_count(0)
        expect(north.locator('.fresh')).to_be_visible()
        self.assertEqual(len(self.stored()['events']), 5)

    def test_widths(self):
        for width in [320, 375, 600, 768, 1280]:
            self.page.set_viewport_size({'width': width, 'height': 850})
            self.assertLessEqual(self.page.evaluate('document.body.scrollWidth'), width)
            self.rows.first.get_by_role('button', name='Check').click()
            self.assertTrue(self.page.evaluate("document.querySelector('dialog').scrollWidth <= document.querySelector('dialog').clientWidth"))
            self.click('Close')


if __name__ == '__main__':
    unittest.main(verbosity=2)
