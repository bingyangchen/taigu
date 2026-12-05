import { fireEvent, render } from "@testing-library/react";
import { expect, test } from "vitest";

import Avatar from "./Avatar";

test.each([null, "", "ftp://example.com/avatar.png"])(
  "shows the default avatar when the avatar is %j",
  (url) => {
    const { container } = render(<Avatar url={url} />);

    expect(container.firstElementChild?.tagName).toBe("svg");
  },
);

test("shows the avatar image when the avatar is an https URL", () => {
  const { container } = render(<Avatar url="https://example.com/avatar.png" />);

  expect(container.querySelector("img")).toHaveAttribute(
    "src",
    "https://example.com/avatar.png",
  );
});

test("shows the default avatar when the image fails to load, until the URL changes", () => {
  const { container, rerender } = render(
    <Avatar url="https://example.com/broken.png" />,
  );

  fireEvent.error(container.querySelector("img") as HTMLImageElement);
  expect(container.firstElementChild?.tagName).toBe("svg");

  rerender(<Avatar url="https://example.com/avatar.png" />);
  expect(container.querySelector("img")).toHaveAttribute(
    "src",
    "https://example.com/avatar.png",
  );
});
