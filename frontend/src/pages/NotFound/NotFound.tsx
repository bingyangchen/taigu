import { Link } from "react-router-dom";

import Button from "../../components/Button/Button";
import PageMessage from "../../components/PageMessage/PageMessage";
import PageMeta from "../../components/PageMeta/PageMeta";
import Env from "../../utils/env";

export default function NotFound() {
  return (
    <>
      <PageMeta title="找不到頁面 | Taigu" noindex />
      <PageMessage
        isWholeScreen
        label="404"
        title="找不到頁面"
        description="這個網址可能已失效或不存在。請返回首頁，重新查看投資總覽與台股紀錄。"
        actions={
          <Button asChild variant="primary_fill" size="l">
            <Link to={Env.frontendRootPath}>返回首頁</Link>
          </Button>
        }
      />
    </>
  );
}
